import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  Pencil,
  ArrowUpFromLine,
  Edit3,
  File,
  FileDiff,
  Folder,
  FolderOpen,
  FolderPlus,
  Link2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { getDict } from '../i18n';
import { useAppStore } from '../store/useAppStore';
import type { LocalEntry, RemoteEntry } from '../types/api';
import { formatBytes, formatTime } from '../utils/format';

export function DualExplorer() {
  const {
    prefs,
    sites,
    activeSiteId,
    connections,
    liveEdits,
    scans,
    connectSite,
    saveFolderPairs,
    scanSite,
    openDiff,
    setDock,
    pushToast,
  } = useAppStore();
  const t = getDict(prefs.language);
  const isFa = prefs.language === 'fa';

  const site = sites.find((s) => s.id === activeSiteId);
  const conn = activeSiteId ? connections[activeSiteId] : undefined;
  const scan = activeSiteId ? scans[activeSiteId] : undefined;

  const [localRel, setLocalRel] = useState('');
  const [remoteDir, setRemoteDir] = useState(site?.remoteRoot ?? '/');
  const [localItems, setLocalItems] = useState<LocalEntry[]>([]);
  const [remoteItems, setRemoteItems] = useState<RemoteEntry[]>([]);
  const [localFilter, setLocalFilter] = useState('');
  const [remoteFilter, setRemoteFilter] = useState('');
  const [syncedBrowsing, setSyncedBrowsing] = useState(true);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [chmodTarget, setChmodTarget] = useState<RemoteEntry | null>(null);
  const [chmodVal, setChmodVal] = useState('0644');

  const [sort, setSort] = useState('name');
  const [editing, setEditing] = useState<{ side: 'local' | 'remote'; entry?: RemoteEntry } | null>(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const form = useRef<HTMLDialogElement>(null);
  const localVersion = useRef(0);
  const remoteVersion = useRef(0);
  const report = (error: unknown) => pushToast('error', error instanceof Error ? error.message : String(error));
  const beginEdit = (side: 'local' | 'remote', entry?: RemoteEntry) => {
    setEditing({ side, entry });
    setName(entry?.name ?? '');
    form.current?.showModal();
    form.current?.querySelector('input')?.focus();
  };
  const statusMap = new Map<string, string>();
  for (const pair of site?.folderPairs ?? []) {
    const root = site!.localRoot.replace(/\\/g, '/').replace(/\/+$/, '');
    const local = pair.localPath.replace(/\\/g, '/');
    if (local !== root && !local.startsWith(root + '/')) continue;
    const prefix = local.slice(root.length).replace(/^\/+/, '');
    const remote = [site!.remoteRoot.replace(/\/+$/, ''), prefix].filter(Boolean).join('/');
    if (pair.remotePath !== (remote.startsWith('/') ? remote : '/' + remote)) continue;
    for (const item of scan?.items ?? []) {
      if (item.pairId === pair.id) statusMap.set([prefix, item.relativePath].filter(Boolean).join('/'), item.status);
    }
  }

  useEffect(() => {
    if (site) {
      setLocalRel('');
      setRemoteDir(site.remoteRoot);
    }
  }, [site?.id]);

  const loadLocal = useCallback(async () => {
    if (!site) return;
    const version = ++localVersion.current;
    setLocalItems([]);
    try {
      const list = await window.remoAPI.local.list(site.id, localRel);
      if (localVersion.current === version) setLocalItems(list);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    }
  }, [site?.id, localRel, pushToast]);

  const loadRemote = useCallback(async () => {
    const version = ++remoteVersion.current;
    setRemoteItems([]);
    if (!site || !conn?.connected) {
      setLoadingRemote(false);
      return;
    }
    setLoadingRemote(true);
    try {
      const list = await window.remoAPI.remote.list(site.id, remoteDir);
      if (version === remoteVersion.current) setRemoteItems(list);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    } finally {
      if (version === remoteVersion.current) setLoadingRemote(false);
    }
  }, [site?.id, remoteDir, conn?.connected, pushToast]);

  useEffect(() => {
    void loadLocal();
  }, [loadLocal, site?.lastSyncedAt]);

  useEffect(() => {
    void loadRemote();
  }, [loadRemote, site?.lastSyncedAt]);

  if (!site) {
    return (
      <div className="flex h-full items-center justify-center text-sm" style={{ color: 'var(--text-muted)' }}>
        {t.sidebar.noHosts}
      </div>
    );
  }

  const remoteRootPrefix = site.remoteRoot === '/' ? '/' : site.remoteRoot.replace(/\/+$/, '') + '/';

  const relFromRemote = (absRemote: string) => {
    if (absRemote === site.remoteRoot) return '';
    if (absRemote.startsWith(remoteRootPrefix)) return absRemote.slice(remoteRootPrefix.length);
    return absRemote.replace(/^\/+/, '');
  };

  const navigateLocal = (nextRel: string) => {
    setLocalRel(nextRel);
    if (syncedBrowsing && conn?.connected) {
      const base = site.remoteRoot === '/' ? '' : site.remoteRoot.replace(/\/+$/, '');
      setRemoteDir(nextRel ? `${base}/${nextRel}` : site.remoteRoot);
    }
  };

  const navigateRemote = (nextRemote: string) => {
    setRemoteDir(nextRemote);
    if (syncedBrowsing) {
      const rel = relFromRemote(nextRemote);
      setLocalRel(rel);
    }
  };

  const goUpLocal = () => {
    if (!localRel) return;
    const parts = localRel.split('/').filter(Boolean);
    parts.pop();
    navigateLocal(parts.join('/'));
  };

  const goUpRemote = () => {
    if (remoteDir === '/' || remoteDir === site.remoteRoot) return;
    const parts = remoteDir.split('/').filter(Boolean);
    parts.pop();
    navigateRemote(parts.length ? '/' + parts.join('/') : '/');
  };

  const enqueueUpload = async (rel: string) => {
    if (!conn?.connected) await connectSite(site.id);
    if (!useAppStore.getState().connections[site.id]?.connected) return;
    const production = site.environment === 'prod';
    if (production && !confirm(`${t.prodGuard.title}\n${site.host}\n${rel}`)) return;
    await window.remoAPI.queue.enqueue([{ siteId: site.id, direction: 'upload', relativePath: rel }], production);
    setDock(true, 'queue');
    pushToast('info', `${t.explorer.upload}: ${rel}`);
  };

  const enqueueDownload = async (remotePath: string) => {
    const rel = relFromRemote(remotePath);
    await window.remoAPI.queue.enqueue([{ siteId: site.id, direction: 'download', relativePath: rel }]);
    setDock(true, 'queue');
    pushToast('info', `${t.explorer.download}: ${rel}`);
  };

  const handleLiveEdit = async (entry: RemoteEntry) => {
    try {
      if (site.environment === 'prod' && !confirm(isFa ? 'ذخیرهٔ فایل، نسخهٔ روی هاست اصلی را تغییر می‌دهد. ادامه می‌دهید؟' : 'Saving this file will update production. Continue?')) return;
      await window.remoAPI.liveEdit.open(site.id, relFromRemote(entry.path));
      pushToast('success', prefs.language === 'fa' ? 'فایل در ویرایشگر باز شد؛ با Save خودکار آپلود می‌شود.' : 'Opened for live edit — auto-uploads on Save.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  const handleChmodSave = async () => {
    if (!chmodTarget) return;
    try {
      await window.remoAPI.remote.chmod(site.id, chmodTarget.path, chmodVal);
      pushToast('success', `CHMOD ${chmodVal} applied`);
      setChmodTarget(null);
      await loadRemote();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  const saveName = async () => {
    if (!editing || saving) return;
    const leaf = name.trim();
    if (!leaf || /[\\/:*?"<>|\x00-\x1f]|[.]$/.test(leaf)) {
      report(isFa ? 'نام معتبر وارد کن.' : 'Enter a valid name.');
      return;
    }
    setSaving(true);
    try {
      if (editing.side === 'local') {
        await window.remoAPI.local.mkdir(site.id, [localRel, leaf].filter(Boolean).join('/'));
        await loadLocal();
      } else {
        const target = remoteDir.replace(/\/+$/, '') + '/' + leaf;
        if (remoteItems.some(item => item.name === leaf)) throw new Error(isFa ? 'این نام وجود دارد.' : 'Name already exists.');
        if (editing.entry) await window.remoAPI.remote.rename(site.id, editing.entry.path, target);
        else await window.remoAPI.remote.mkdir(site.id, target);
        await loadRemote();
      }
      form.current?.close();
    } catch (error) {
      form.current?.close();
      report(error);
    } finally {
      setSaving(false);
    }
  };
  const compare = (a: LocalEntry | RemoteEntry, b: LocalEntry | RemoteEntry) =>
    Number(b.type === 'dir') - Number(a.type === 'dir') ||
    (sort === 'size' ? b.size - a.size : sort === 'date' ? b.modifiedAt - a.modifiedAt : 0) ||
    a.name.localeCompare(b.name, prefs.language, { numeric: true });
  const filteredLocal = localItems.filter((i) => i.name.toLowerCase().includes(localFilter.toLowerCase())).sort(compare);
  const filteredRemote = remoteItems.filter((i) => i.name.toLowerCase().includes(remoteFilter.toLowerCase())).sort(compare);

  const statusDot = (rel: string) => {
    const st = statusMap.get(rel);
    if (st === 'committed-unsynced') return 'bg-violet-400';
    if (st === 'local-modified') return 'bg-amber-400';
    if (st === 'local-new') return 'bg-emerald-400';
    if (st === 'conflict') return 'bg-rose-400';
    if (st === 'remote-modified' || st === 'remote-new') return 'bg-sky-400';
    return 'bg-transparent';
  };

  return (
    <div className="flex h-full flex-col gap-3 p-4 animate-remo-in">
      <dialog ref={form} className="card-elevated m-auto w-96 rounded-2xl p-5 text-[var(--text-primary)] backdrop:bg-black/60"
        aria-labelledby="name-title" onClose={() => setEditing(null)}>
        <form className="space-y-4" onSubmit={e => { e.preventDefault(); void saveName(); }}>
          <h2 id="name-title" className="font-semibold">{editing?.entry ? (isFa ? 'تغییر نام' : 'Rename') : t.explorer.newFolder}</h2>
          <p className="font-mono-code truncate text-xs">{editing?.side === 'local' ? localRel || site.localRoot : remoteDir}</p>
          <input required dir="auto" maxLength={255} className="w-full rounded-lg border border-[var(--border-strong)] p-2 text-sm"
            value={name} onChange={e => setName(e.target.value)} aria-labelledby="name-title"/>
          <div className="flex justify-end gap-3 text-sm">
            <button type="button" disabled={saving} onClick={() => form.current?.close()}>{t.sync.cancel}</button>
            <button disabled={saving || !name.trim() || name === editing?.entry?.name} className="rounded-lg bg-indigo-600 px-4 py-2 text-white">{isFa ? 'ذخیره' : 'Save'}</button>
          </div>
        </form>
      </dialog>
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setSyncedBrowsing((v) => !v)}
            className={`flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition ${
              syncedBrowsing
                ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-300'
                : 'hover:bg-white/5'
            }`}
            style={syncedBrowsing ? undefined : { borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
          >
            <Link2 className="h-3.5 w-3.5" />
            {t.explorer.syncedBrowsing}
          </button>

          <button
            onClick={async () => {
              const absLocal = localRel
                ? `${site.localRoot.replace(/[\\/]+$/, '')}\\${localRel.replace(/\//g, '\\')}`
                : site.localRoot;
              if (!absLocal) {
                pushToast('warn', isFa ? 'ابتدا مسیر پروژه را در تنظیمات هاست ثبت کن.' : 'Set a local project root first.');
                return;
              }
              const label =
                localRel.split('/').filter(Boolean).pop() ||
                remoteDir.split('/').filter(Boolean).pop() ||
                'Folder';
              const existing = site.folderPairs ?? [];
              if (existing.some((p) => p.localPath === absLocal && p.remotePath === remoteDir)) {
                pushToast('info', isFa ? 'این دو پوشه قبلاً جفت شده‌اند.' : 'These folders are already paired.');
                return;
              }
              await saveFolderPairs(site.id, [
                ...existing,
                {
                  id: `pair_${Date.now().toString(36)}`,
                  label,
                  localPath: absLocal,
                  remotePath: remoteDir,
                  enabled: true,
                },
              ]);
              await scanSite(site.id, false);
            }}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            {isFa ? 'جفت‌کردن همین دو پوشه برای سینک' : 'Pair These Folders'}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <select value={sort} aria-label={isFa ? 'ترتیب' : 'Sort'} onChange={e => setSort(e.target.value)}
            className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-xs">
            <option value="name">{isFa ? 'نام' : 'Name'}</option>
            <option value="date">{isFa ? 'جدیدترین' : 'Newest'}</option>
            <option value="size">{isFa ? 'بزرگ‌ترین' : 'Largest'}</option>
          </select>
          <button
            onClick={() => {
              void loadLocal();
              void loadRemote();
            }}
            className="flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium hover:bg-white/5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {t.explorer.refresh}
          </button>
        </div>
      </div>

      {liveEdits.some(session => session.siteId === site.id) && (
        <div className="max-h-24 overflow-auto rounded-lg border border-amber-500/30 bg-amber-500/10 px-3">
          {liveEdits.filter(session => session.siteId === site.id).map(session => (
            <div key={session.id} className="flex items-center gap-3 py-2 text-xs">
              <Edit3 size={14}/><span>{t.explorer.liveEdit}</span>
              <span className="font-mono-code flex-1 truncate" title={session.relativePath}>{session.relativePath}</span>
              <span title={session.error}>{session.error || (isFa ? (session.status === 'uploading' ? 'در حال ارسال' : 'ارسال هنگام ذخیره') : session.status)}</span>
              <button disabled={session.status === 'uploading'} className="rounded-lg border border-amber-500/40 px-3 py-1"
                onClick={() => {
                  if (confirm(isFa ? 'ویرایش زنده متوقف و نسخهٔ موقت حذف شود؟' : 'Stop live editing and remove the temporary copy?')) {
                    void window.remoAPI.liveEdit.close(session.id).catch(report);
                  }
                }}>{isFa ? 'توقف' : 'Stop'}</button>
            </div>
          ))}
        </div>
      )}
      {/* Dual panes */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-2">
        {/* LOCAL PANE */}
        <section className="card-elevated flex min-h-0 flex-col overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between border-b px-3.5 py-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex min-w-0 items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-indigo-400" />
              <span className="text-xs font-semibold">{t.explorer.localPane}</span>
              <span className="font-mono-code truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                /{localRel}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => void window.remoAPI.local.openInExplorer(site.id, localRel)}
                title={t.explorer.openExplorer}
                className="rounded-md p-1.5 hover:bg-white/10"
                style={{ color: 'var(--text-secondary)' }}
              >
                <FolderOpen className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => beginEdit('local')}
                title={t.explorer.newFolder}
                className="rounded-md p-1.5 hover:bg-white/10"
                style={{ color: 'var(--text-secondary)' }}
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 border-b px-3 py-1.5" style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface-2)' }}>
            <button onClick={goUpLocal} className="font-mono-code rounded px-1.5 py-0.5 text-xs hover:bg-white/10">
              ..
            </button>
            <div className="flex flex-1 items-center gap-1.5 rounded-md px-2 py-1" style={{ background: 'var(--bg-surface)' }}>
              <Search className="h-3 w-3" style={{ color: 'var(--text-muted)' }} />
              <input
                value={localFilter}
                onChange={(e) => setLocalFilter(e.target.value)}
                placeholder={t.explorer.filterPlaceholder}
                className="w-full bg-transparent text-xs outline-none"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
            {filteredLocal.length === 0 ? (
              <div className="py-12 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                {t.explorer.emptyDir}
              </div>
            ) : (
              filteredLocal.map((item) => (
                <div
                  key={item.relativePath}
                  onDoubleClick={() => item.type === 'dir' && navigateLocal(item.relativePath)}
                  className={`group flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-white/5 ${
                    item.ignored ? 'opacity-45' : ''
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDot(item.relativePath)}`} />
                    {item.type === 'dir' ? (
                      <Folder className="h-4 w-4 shrink-0 text-indigo-400" />
                    ) : (
                      <File className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                    )}
                    <span className="font-mono-code truncate">{item.name}</span>
                    {item.sensitive && <ShieldAlert className="h-3 w-3 shrink-0 text-emerald-400" />}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span className="tabular-nums hidden text-[10px] sm:inline" style={{ color: 'var(--text-muted)' }}>
                      {item.type === 'file' ? formatBytes(item.size) : 'DIR'}
                    </span>
                    {item.type === 'file' && (
                      <div className="flex items-center gap-1 opacity-0 transition group-hover:opacity-100">
                        <button
                          onClick={() => void openDiff(site.id, item.relativePath, conn?.connected ? 'remote' : 'git')}
                          title={t.sync.compare}
                          className="rounded p-1 hover:bg-white/10"
                        >
                          <FileDiff className="h-3.5 w-3.5 text-cyan-400" />
                        </button>
                        <button
                          onClick={() => void enqueueUpload(item.relativePath).catch(report)}
                          title={t.explorer.upload}
                          className="rounded p-1 hover:bg-indigo-500/20"
                        >
                          <ArrowUpFromLine className="h-3.5 w-3.5 text-indigo-400" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* REMOTE PANE */}
        <section className="card-elevated flex min-h-0 flex-col overflow-hidden rounded-2xl">
          <div className="flex items-center justify-between border-b px-3.5 py-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex min-w-0 items-center gap-2">
              <span className={`h-2 w-2 rounded-full ${conn?.connected ? 'bg-emerald-400' : 'bg-slate-500'}`} />
              <span className="text-xs font-semibold">{t.explorer.remotePane}</span>
              <span className="font-mono-code truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {remoteDir}
              </span>
            </div>
            <button
              disabled={!conn?.connected} onClick={() => beginEdit('remote')}
                title={t.explorer.newFolder}
              className="rounded-md p-1.5 hover:bg-white/10"
              style={{ color: 'var(--text-secondary)' }}
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-2 border-b px-3 py-1.5" style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface-2)' }}>
            <button disabled={remoteDir === site.remoteRoot} onClick={goUpRemote} className="font-mono-code rounded px-1.5 py-0.5 text-xs hover:bg-white/10">
              ..
            </button>
            <div className="flex flex-1 items-center gap-1.5 rounded-md px-2 py-1" style={{ background: 'var(--bg-surface)' }}>
              <Search className="h-3 w-3" style={{ color: 'var(--text-muted)' }} />
              <input
                value={remoteFilter}
                onChange={(e) => setRemoteFilter(e.target.value)}
                placeholder={t.explorer.filterPlaceholder}
                className="w-full bg-transparent text-xs outline-none"
              />
            </div>
          </div>

          {!conn?.connected ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
              <Upload className="h-8 w-8 text-cyan-400/60" />
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {t.explorer.connectPrompt}
              </p>
              <button
                onClick={() => void connectSite(site.id)}
                className="rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
              >
                {t.overview.connectNow}
              </button>
            </div>
          ) : loadingRemote ? (
            <div className="flex flex-1 items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>
              {t.common.loading}
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
              {filteredRemote.length === 0 ? (
                <div className="py-12 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                  {t.explorer.emptyDir}
                </div>
              ) : (
                filteredRemote.map((item) => (
                  <div
                    key={item.path}
                    onDoubleClick={() => item.type === 'dir' && navigateRemote(item.path)}
                    className="group flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-white/5"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      {item.type === 'dir' ? (
                        <Folder className="h-4 w-4 shrink-0 text-cyan-400" />
                      ) : (
                        <File className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                      )}
                      <span className="font-mono-code truncate">{item.name}</span>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono-code hidden text-[10px] md:inline" style={{ color: 'var(--text-muted)' }}>
                        {item.permissions ?? '—'}
                      </span>
                      <span className="tabular-nums hidden text-[10px] sm:inline" style={{ color: 'var(--text-muted)' }}>
                        {item.type === 'file' ? formatBytes(item.size) : formatTime(item.modifiedAt)}
                      </span>
                      <div className="flex items-center gap-1 opacity-0 transition group-hover:opacity-100">
                        {item.type === 'file' && (
                          <>
                            <button onClick={() => void handleLiveEdit(item)} title={t.explorer.liveEdit} className="rounded p-1 hover:bg-white/10">
                              <Edit3 className="h-3.5 w-3.5 text-amber-400" />
                            </button>
                            <button onClick={() => void enqueueDownload(item.path).catch(report)} title={t.explorer.download} className="rounded p-1 hover:bg-sky-500/20">
                              <ArrowDownToLine className="h-3.5 w-3.5 text-sky-400" />
                            </button>
                          </>
                        )}
                        <button title={isFa ? 'تغییر نام' : 'Rename'} onClick={() => beginEdit('remote', item)} className="rounded p-1 hover:bg-white/10">
                          <Pencil size={14}/>
                        </button>
                        <button
                          onClick={() => {
                            setChmodTarget(item);
                            setChmodVal(item.permissions ?? (item.type === 'dir' ? '0755' : '0644'));
                          }}
                          title={t.explorer.chmod}
                          className="rounded p-1 hover:bg-white/10"
                        >
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                        </button>
                        <button
                          onClick={async () => {
                            if (!confirm(`${t.explorer.delete}: ${item.name}?`)) return;
                            await window.remoAPI.remote.delete(site.id, item.path, item.type === 'dir').catch(report);
                            await loadRemote();
                          }}
                          title={t.explorer.delete}
                          className="rounded p-1 hover:bg-rose-500/20"
                        >
                          <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </div>

      {/* Clear color legend */}
      <div className="flex flex-wrap items-center gap-4 px-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-violet-400" /> {isFa ? 'کامیت شده (آپلود نشده)' : 'Committed'}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-amber-400" /> {isFa ? 'تغییر روی کامپیوتر' : 'Changed locally'}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-400" /> {isFa ? 'جدید روی کامپیوتر' : 'New local'}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-sky-400" /> {isFa ? 'جدیدتر روی هاست' : 'Newer on host'}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-rose-400" /> {isFa ? 'تداخل دوطرفه' : 'Conflict'}</span>
      </div>

      {/* CHMOD Modal */}
      {chmodTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="card-elevated w-full max-w-xs rounded-2xl p-5 animate-remo-in">
            <h3 className="text-sm font-semibold">{t.explorer.chmod}</h3>
            <p className="font-mono-code mt-1 truncate text-xs" style={{ color: 'var(--text-muted)' }}>
              {chmodTarget.path}
            </p>
            <input
              value={chmodVal}
              onChange={(e) => setChmodVal(e.target.value)}
              className="font-mono-code mt-3 w-full rounded-lg border px-3 py-2 text-sm outline-none"
              style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)' }}
              placeholder="0644"
            />
            <div className="mt-2 flex flex-wrap gap-1.5 text-[10px]">
              {['0644', '0600', '0755', '0775'].map((p) => (
                <button
                  key={p}
                  onClick={() => setChmodVal(p)}
                  className="font-mono-code rounded border px-2 py-0.5 hover:border-indigo-400"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  {p}
                </button>
              ))}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={() => setChmodTarget(null)} className="rounded-lg border px-3 py-1.5 text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
                {t.common.cancel}
              </button>
              <button onClick={() => void handleChmodSave()} className="rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white">
                {t.common.apply}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
