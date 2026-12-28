import { useEffect, useState } from 'react';
import { FolderGit2, FolderSync, LayoutDashboard } from 'lucide-react';
import { ActivityDock } from './components/ActivityDock';
import { CommandPalette } from './components/CommandPalette';
import { DiffModal } from './components/DiffModal';
import { DualExplorer } from './components/DualExplorer';
import { HostOverview } from './components/HostOverview';
import { ImportFileZillaModal } from './components/ImportFileZillaModal';
import { LockScreen, ProdGuardModal, ToastStack, TrustPromptModal } from './components/ModalsAndLock';
import { SecurityModal } from './components/SecurityModal';
import { Sidebar } from './components/Sidebar';
import { SiteModal } from './components/SiteModal';
import { SyncCenter } from './components/SyncCenter';
import { TitleBar } from './components/TitleBar';
import { getDict } from './i18n';
import { useAppStore } from './store/useAppStore';
import type { SyncMode } from './types/api';

export function App() {
  const {
    initialized,
    prefs,
    securityStatus,
    activeSiteId,
    activeTab,
    scans,
    sites,
    connections,
    siteModalOpen,
    editingSite,
    setActiveTab,
    init,
  } = useAppStore();

  const [startupError, setStartupError] = useState('');
  const [syncJump, setSyncJump] = useState<{ siteId?: string; filter?: string; mode?: SyncMode; nonce: number }>({ nonce: 0 });

  useEffect(() => {
    void init().catch(error => setStartupError(String(error)));
  }, [init]);

  // Idle Auto-Lock timer (active only when Master Passphrase Lock is enabled & configured > 0m)
  useEffect(() => {
    const minutes = prefs.autoLockMinutes;
    if (!securityStatus?.masterLockEnabled || securityStatus?.isLocked || !minutes || minutes <= 0) {
      return;
    }
    const timeoutMs = minutes * 60_000;
    let timer: ReturnType<typeof setTimeout>;
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        void window.remoAPI.security.lockNow().then(() => {
          void useAppStore.getState().refreshSecurity();
        });
      }, timeoutMs);
    };
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'wheel'];
    events.forEach((ev) => window.addEventListener(ev, reset, { passive: true }));
    reset();
    return () => {
      clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, reset));
    };
  }, [prefs.autoLockMinutes, securityStatus?.masterLockEnabled, securityStatus?.isLocked]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('.fixed.inset-0, dialog[open]') || securityStatus?.isLocked) return;
      if (!e.altKey || e.ctrlKey || e.metaKey || !activeSiteId) return;
      if (e.key === '1') {
        e.preventDefault();
        setActiveTab('overview');
      } else if (e.key === '2') {
        e.preventDefault();
        setActiveTab('sync');
      } else if (e.key === '3') {
        e.preventDefault();
        setActiveTab('explorer');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSiteId, setActiveTab, securityStatus?.isLocked]);

  if (startupError) return <div role="alert" className="grid h-screen place-content-center gap-4 text-center">
    <p className="selectable">{startupError}</p>
    <button className="rounded-lg bg-indigo-600 p-2 text-white" onClick={() => location.reload()}>تلاش دوباره / Retry</button>
  </div>;
  if (!initialized) {
    return <div className="app-surface-bg h-screen w-screen" />;
  }

  if (securityStatus?.isLocked) {
    return (
      <>
        <LockScreen />
        <ToastStack />
      </>
    );
  }

  const t = getDict(prefs.language);
  const isFa = prefs.language === 'fa';
  const changedCount = activeSiteId ? scans[activeSiteId]?.counts.totalChanged ?? 0 : 0;
  const activeSite = activeSiteId ? sites.find((s) => s.id === activeSiteId) : undefined;
  const activePairsCount = activeSite?.folderPairs?.length ?? 0;
  const activeConnected = activeSiteId ? Boolean(connections[activeSiteId]?.connected) : false;

  const navTabs = [
    {
      id: 'overview' as const,
      label: isFa ? 'پوشه‌های سینک' : 'Folder Pairs',
      hint: 'Alt+1',
      icon: LayoutDashboard,
      badge: activePairsCount > 0 ? String(activePairsCount) : isFa ? 'تنظیم' : 'Setup',
      badgeClass:
        activePairsCount > 0
          ? 'bg-slate-500/15 text-slate-700 dark:text-slate-200'
          : 'bg-amber-500/20 text-amber-800 dark:text-amber-200',
    },
    {
      id: 'sync' as const,
      label: isFa ? 'همگام‌سازی و گیت' : 'Sync & Git',
      hint: 'Alt+2',
      icon: FolderGit2,
      badge: changedCount > 0 ? String(changedCount) : undefined,
      badgeClass: 'bg-violet-500/20 text-violet-800 dark:text-violet-200',
    },
    {
      id: 'explorer' as const,
      label: isFa ? 'مدیریت فایل' : 'Dual Explorer',
      hint: 'Alt+3',
      icon: FolderSync,
      badge: undefined,
      badgeClass: '',
    },
  ];

  return (
    <div className="app-surface-bg flex h-screen w-screen flex-col overflow-hidden">
      <TitleBar />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {sites.length > 0 && <Sidebar />}

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Prominent segmented top navigation tabs */}
          {activeSiteId && (
            <nav
              className="workspace-nav flex shrink-0 items-center justify-between border-b px-5"
              style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
            >
              <div
                className="flex items-center gap-1.5 rounded-2xl border p-1.5"
                style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface-2)' }}
                role="tablist"
                aria-label={isFa ? 'بخش‌های اصلی' : 'Workspace views'}
              >
                {navTabs.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveTab(tab.id)}
                      title={`${tab.label} (${tab.hint})`}
                      className={`group flex items-center gap-2 rounded-xl px-4 py-2 text-[13px] font-bold transition-all ${
                        isActive
                          ? 'bg-gradient-to-r from-indigo-600 to-cyan-600 text-white shadow-md shadow-indigo-500/25'
                          : 'hover:bg-[var(--bg-hover)]'
                      }`}
                      style={isActive ? undefined : { color: 'var(--text-secondary)' }}
                    >
                      <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={isActive ? 2.4 : 2} />
                      <span className="whitespace-nowrap">{tab.label}</span>
                      {tab.badge && (
                        <span
                          className={`tabular-nums rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            isActive ? 'bg-white/25 text-white' : tab.badgeClass
                          }`}
                        >
                          {tab.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="hidden items-center gap-3 xl:flex">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                    activeConnected
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-500/25 bg-slate-500/10 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <span className={`h-2 w-2 rounded-full ${activeConnected ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                  {activeConnected ? t.titlebar.connected : t.titlebar.disconnected}
                </span>
                <span className="text-[11px] font-medium text-emerald-700/80 dark:text-emerald-400/80">
                  {activeSite?.protocol.toUpperCase()}
                </span>
              </div>
            </nav>
          )}

          {/* Active workspace view */}
          <div key={activeSiteId} className="min-h-0 flex-1 overflow-hidden">
            {activeTab === 'overview' && (
              <HostOverview
                onJumpToSync={(filter, mode) => {
                  setSyncJump({ siteId: activeSiteId ?? undefined, filter, mode, nonce: Date.now() });
                  setActiveTab('sync');
                }}
              />
            )}
            {activeTab === 'sync' && (
              <SyncCenter
                key={syncJump.nonce}
                initialFilter={syncJump.siteId === activeSiteId ? syncJump.filter : 'all'}
                initialMode={syncJump.siteId === activeSiteId ? syncJump.mode : undefined}
              />
            )}
            {activeTab === 'explorer' && <DualExplorer />}
          </div>

          {activeSite && <ActivityDock />}
        </main>
      </div>

      {/* Global Modals */}
      {siteModalOpen && <SiteModal key={editingSite?.id ?? 'new'} />}
      <SecurityModal />
      <ImportFileZillaModal />
      <CommandPalette />
      <DiffModal />
      <TrustPromptModal />
      <ProdGuardModal />
      <ToastStack />
    </div>
  );
}
export default App;
