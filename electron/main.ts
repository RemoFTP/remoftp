import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  app,
  BrowserWindow,
  Menu,
  nativeImage,
  Notification,
  safeStorage,
  session,
  Tray,
} from 'electron';
import { registerIpcHandlers } from './ipc/registerHandlers';
import { AuditLog } from './security/auditLog';
import { LockManager } from './security/lockManager';
import { TrustStore } from './security/trustStore';
import { SecretVault, type VaultCryptoBackend } from './security/vault';
import { ConfigStore } from './services/configStore';
import { LiveEditService } from './services/liveEditService';
import { PoolManager } from './services/poolManager';
import { SnapshotService } from './services/snapshotService';
import { TransferQueue } from './services/transferQueue';
import { WatcherService } from './services/watcherService';
import type { TrustPromptRequest } from './types';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
const pendingTrustPrompts = new Map<string, { resolve: (accepted: boolean) => void; timer: NodeJS.Timeout }>();
const MAX_PENDING_TRUST_PROMPTS = 16;

// Single instance lock prevents duplicate watchers & vault race conditions
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function createElectronDpapiBackend(): VaultCryptoBackend {
  return {
    name: process.platform === 'win32' ? 'Windows DPAPI (safeStorage)' : 'OS Keychain (safeStorage)',
    isAvailable: () => safeStorage.isEncryptionAvailable(),
    encrypt: (plaintext: string) => safeStorage.encryptString(plaintext).toString('base64'),
    decrypt: (ciphertext: string) => safeStorage.decryptString(Buffer.from(ciphertext, 'base64')),
  };
}

function send(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function getIconPath(): string {
  const devIcon = path.join(__dirname, '..', 'build', 'icon.png');
  return devIcon;
}

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    frame: false,
    show: false,
    backgroundColor: '#090B10',
    icon: getIconPath(),
    ...(process.platform === 'win32' ? { backgroundMaterial: 'mica' as const } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false,
    },
  });

  // Strict security: allow navigation ONLY to the bundled index.html (or Vite dev server in dev)
  const appIndexUrl = pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html')).href.toLowerCase();
  win.webContents.on('will-navigate', (event, url) => {
    const devUrl = process.env.VITE_DEV_SERVER_URL;
    if (devUrl && url.startsWith(devUrl)) return;
    if (url.toLowerCase().split('#')[0].split('?')[0] === appIndexUrl) return;
    event.preventDefault();
  });
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  win.once('ready-to-show', () => win.show());

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  return win;
}

function buildTray(configStore: ConfigStore): void {
  try {
    const img = nativeImage.createFromPath(getIconPath()).resize({ width: 16, height: 16 });
    tray = new Tray(img);
    tray.setToolTip('RemoFTP — Zero-Plaintext Sync');
    const refresh = () => {
      const isFa = configStore.getPreferences().language === 'fa';
      const menu = Menu.buildFromTemplate([
        {
          label: isFa ? 'باز کردن RemoFTP' : 'Open RemoFTP',
          click: () => {
            if (mainWindow) {
              mainWindow.show();
              mainWindow.focus();
            }
          },
        },
        { type: 'separator' },
        {
          label: isFa ? 'خروج کامل' : 'Quit RemoFTP',
          click: () => {
            configStore.updatePreferences({ minimizeToTray: false });
            app.quit();
          },
        },
      ]);
      tray?.setContextMenu(menu);
    };
    refresh();
    tray.on('double-click', () => {
      mainWindow?.show();
      mainWindow?.focus();
    });
  } catch {
    // Tray creation optional on headless environments
  }
}

app.whenReady().then(() => {
  app.setAppUserModelId('io.remoftp.desktop');

  // Deny all browser permissions (camera, microphone, geolocation, notifications-from-web, etc.)
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);

  // Enforce strict CSP at HTTP header level (prod has zero localhost allowances)
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  const cspHeader = devUrl
    ? "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' http://127.0.0.1:5173 ws://127.0.0.1:5173; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none';"
    : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none';";
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [cspHeader],
        'X-Content-Type-Options': ['nosniff'],
      },
    });
  });

  const userDataDir = app.getPath('userData');

  const configStore = new ConfigStore(userDataDir);
  const vault = new SecretVault(userDataDir, createElectronDpapiBackend());
  const trustStore = new TrustStore(userDataDir);
  const auditLog = new AuditLog(userDataDir);
  const lockManager = new LockManager(userDataDir);
  const snapshots = new SnapshotService(userDataDir);
  const pool = new PoolManager(configStore, vault, trustStore, auditLog);
  const queue = new TransferQueue(configStore, pool, snapshots, auditLog);
  const watcher = new WatcherService();
  const liveEdit = new LiveEditService(configStore, pool);
  liveEdit.cleanupTempRoot();

  // Wire TLS / SSH host key verification prompt to renderer modal
  trustStore.setPromptHandler((prompt: TrustPromptRequest) => {
    if (pendingTrustPrompts.size >= MAX_PENDING_TRUST_PROMPTS) {
      return Promise.resolve(false);
    }
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        const entry = pendingTrustPrompts.get(prompt.requestId);
        if (entry) {
          pendingTrustPrompts.delete(prompt.requestId);
          entry.resolve(false);
        }
      }, 120000);
      pendingTrustPrompts.set(prompt.requestId, { resolve, timer });
      send('event:trustPrompt', prompt);
    });
  });

  pool.setListeners(
    (entry) => send('event:console', entry),
    (status) => send('event:connection', status),
  );
  auditLog.onEntry((entry) => send('event:audit', entry));
  liveEdit.setListener((sessions) => send('event:liveEdit', sessions));

  queue.start(
    (jobs, telemetry) => send('event:queue', { jobs, telemetry }),
    (siteId) => send('event:batchComplete', siteId),
  );

  watcher.setListener((payload) => {
    send('event:watch', payload);
    const prefs = configStore.getPreferences();
    if (prefs.notifyOnChanges && mainWindow && !mainWindow.isFocused() && Notification.isSupported()) {
      const site = configStore.getSite(payload.siteId);
      const isFa = prefs.language === 'fa';
      const n = new Notification({
        title: `RemoFTP · ${site?.name ?? ''}`,
        body: isFa
          ? `${payload.changedCount} فایل تغییر کرده و آماده سینک است.`
          : `${payload.changedCount} file(s) changed and ready to sync.`,
      });
      n.on('click', () => {
        mainWindow?.show();
        mainWindow?.focus();
      });
      n.show();
    }
  });

  registerIpcHandlers({
    getWindow: () => mainWindow,
    configStore,
    vault,
    trustStore,
    auditLog,
    lockManager,
    pool,
    queue,
    watcher,
    snapshots,
    liveEdit,
    resolveTrustPrompt: (requestId, accepted) => {
      const entry = pendingTrustPrompts.get(requestId);
      if (entry) {
        clearTimeout(entry.timer);
        pendingTrustPrompts.delete(requestId);
        entry.resolve(accepted);
      }
    },
    updateTrayMenu: () => {
      if (tray) {
        const isFa = configStore.getPreferences().language === 'fa';
        tray.setContextMenu(
          Menu.buildFromTemplate([
            { label: isFa ? 'باز کردن RemoFTP' : 'Open RemoFTP', click: () => { mainWindow?.show(); mainWindow?.focus(); } },
            { type: 'separator' },
            { label: isFa ? 'خروج کامل' : 'Quit RemoFTP', click: () => { configStore.updatePreferences({ minimizeToTray: false }); app.quit(); } },
          ]),
        );
      }
    },
  });

  mainWindow = createMainWindow();
  buildTray(configStore);
  watcher.syncAll(configStore.listSites());
  auditLog.record('security', 'boot', `RemoFTP started (${vault.getBackendName()})`);

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('before-quit', async () => {
    for (const [id, entry] of pendingTrustPrompts.entries()) {
      clearTimeout(entry.timer);
      pendingTrustPrompts.delete(id);
      entry.resolve(false);
    }
    watcher.closeAll();
    liveEdit.closeAll();
    queue.stop();
    await pool.disconnectAll();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
