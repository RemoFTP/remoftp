import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpFromLine,
  ChevronsDownUp,
  ChevronsUpDown,
  FileUp,
  FolderPlus,
  GitCommitHorizontal,
  Plug,
  PlugZap,
  Plus,
  RefreshCw,
  Settings2,
  ShieldCheck,
  FolderGit2,
  Server,
  ArrowLeftRight,
} from 'lucide-react';
import { getDict } from '../i18n';
import { useAppStore } from '../store/useAppStore';
import type { FolderPair, SyncItem, SyncMode } from '../types/api';
import { FolderPairCard } from './FolderPairCard';
import { FolderPairModal } from './FolderPairModal';

interface Props {
  onJumpToSync: (filter?: string, mode?: SyncMode) => void;
}

export function HostOverview({ onJumpToSync }: Props) {
  const {
    prefs,
    sites,
    activeSiteId,
    connections,
    scans,
    scanningSites,
    connectSite,
    disconnectSite,
    scanSite,
    saveFolderPairs,
    openSiteModal,
    setImportModalOpen,
    openDiff,
    pushToast,
    setDock,
    requestProdGuard,
  } = useAppStore();
  const t = getDict(prefs.language);
  const isFa = prefs.language === 'fa';

  const [pairModalOpen, setPairModalOpen] = useState(false);
  const [editingPair, setEditingPair] = useState<FolderPair | null>(null);
  const [expandedPairs, setExpandedPairs] = useState<Set<string>>(new Set());
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());
  const autoExpandedSiteRef = useRef<string | null>(null);

  const site = sites.find((s) => s.id === activeSiteId);
  const singlePairId = site?.folderPairs?.length === 1 ? site.folderPairs[0].id : null;
  const siteChangedCount = site ? scans[site.id]?.counts.totalChanged ?? 0 : 0;

  useEffect(() => {
    if (!site || !singlePairId || siteChangedCount === 0) return;
    if (autoExpandedSiteRef.current === `${site.id}:${singlePairId}`) return;
    autoExpandedSiteRef.current = `${site.id}:${singlePairId}`;
    setExpandedPairs((prev) => new Set(prev).add(singlePairId));
  }, [site, singlePairId, siteChangedCount]);

  if (!site) {
    return (
      <div className="welcome h-full overflow-auto">
        <section className="mx-auto w-full max-w-xl text-center animate-remo-in">
          <div className="route-art" dir="ltr" aria-hidden="true">
            <div><FolderGit2 /></div>
            <span><ArrowLeftRight /></span>
            <div><Server /></div>
          </div>
          <h1 className="text-3xl font-bold tracking-tight">
            {isFa ? 'پروژه‌ات را به هاست وصل کن' : 'Connect your project to a host'}
          </h1>
          <p className="mx-auto mt-4 max-w-md text-sm leading-7 text-[var(--text-secondary)]">
            {isFa ? 'پوشه‌های کامپیوتر و هاست را جفت کن. تغییرات را کنار هم ببین و فقط فایل‌های دلخواهت را انتقال بده.' :
              'Pair local and remote folders, compare changes side by side, and transfer only the files you choose.'}
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <button onClick={() => openSiteModal(null)}
              className="flex items-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white">
              <Plus size={18} />{t.sidebar.addHost}
            </button>
            <button onClick={() => setImportModalOpen(true)}
              className="card-elevated flex items-center gap-2 rounded-xl px-5 py-3 text-sm font-medium">
              <FileUp size={17} />{t.sidebar.importFz}
            </button>
          </div>
          <p className="mt-8 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
            <ShieldCheck size={15} className="text-emerald-500"/>
            {isFa ? 'ذخیره رمزها روی همین دستگاه' : 'Credentials stored on this device'}
            <span>·</span><bdi dir="ltr">SFTP · FTPS · FTP</bdi>
          </p>
        </section>
      </div>
    );
  }

  const conn = connections[site.id];
  const scan = scans[site.id];
  const isScanning = Boolean(scanningSites[site.id]);
  const pairs = site.folderPairs ?? [];
  const totalChanged = scan?.counts.totalChanged ?? 0;

  const toggleExpand = (pairId: string) => {
    setExpandedPairs((prev) => {
      const next = new Set(prev);
      if (next.has(pairId)) next.delete(pairId);
      else next.add(pairId);
      return next;
    });
  };

  const toggleSelectItem = (key: string) => {
    setSelectedItems((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const updateSelection = (keys: string[], select: boolean) => {
    setSelectedItems((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (select) next.add(k);
        else next.delete(k);
      }
      return next;
    });
  };

  const expandAllPairs = () => setExpandedPairs(new Set(pairs.map((p) => p.id)));
  const collapseAllPairs = () => setExpandedPairs(new Set());
  const allExpanded = pairs.length > 0 && pairs.every((p) => expandedPairs.has(p.id));

  const handleSavePair = async (pair: FolderPair) => {
    const exists = pairs.some((p) => p.id === pair.id);
    const nextPairs = exists ? pairs.map((p) => (p.id === pair.id ? pair : p)) : [...pairs, pair];
    if (!await saveFolderPairs(site.id, nextPairs)) return false;
    setExpandedPairs((prev) => new Set(prev).add(pair.id));
    // Auto-scan only this newly added/edited pair if connected (or locally if offline)
    await scanSite(site.id, false);
    return true;
  };

  const handleDeletePair = async (pair: FolderPair) => {
    if (!confirm(isFa ? `حذف جفت پوشه «${pair.label}»؟ (فایل‌های شما پاک نمی‌شوند)` : `Remove folder pair "${pair.label}"? (No files are deleted)`)) {
      return;
    }
    const nextPairs = pairs.filter((p) => p.id !== pair.id);
    await saveFolderPairs(site.id, nextPairs);
    await scanSite(site.id, false);
  };

  const handleTogglePairEnabled = async (pair: FolderPair) => {
    const nextPairs = pairs.map((p) => (p.id === pair.id ? { ...p, enabled: !p.enabled } : p));
    await saveFolderPairs(site.id, nextPairs);
    await scanSite(site.id, false);
  };

  const runSync = async (mode: SyncMode, pairIds?: string[], specificPaths?: string[]) => {
    if (!conn?.connected) {
      await connectSite(site.id);
    }
    if (!useAppStore.getState().connections[site.id]?.connected) return;
    const current = useAppStore.getState().scans[site.id];
    if (!current?.remoteConnected || current.pairSummaries.some(p =>
      p.enabled && (!pairIds || pairIds.includes(p.pairId)) && (!p.scanned || p.error))) {
      await scanSite(site.id, true, pairIds);
      pushToast('info', isFa ? 'نتیجه بررسی را پیش از انتقال ببینید.' : 'Review the refreshed scan before transferring.');
      return;
    }
    const req = {
      siteId: site.id,
      scannedAt: current.scannedAt,
      mode,
      policy: site.defaultConflictPolicy,
      pairIds,
      selectedPaths: specificPaths,
      updateDeployedCommit: mode === 'committed',
    };
    if (site.environment === 'prod' && mode !== 'pull') {
      requestProdGuard(
        req,
        `${site.name} · ${t.sync.modes[mode]}${pairIds ? ` (${pairIds.length} folder)` : ''}`,
      );
      return;
    }
    try {
      const res = await window.remoAPI.sync.execute(req);
      setDock(true, 'queue');
      if (res.queuedCount === 0) {
        pushToast('info', isFa ? 'فایلی برای انتقال در این حالت پیدا نشد.' : 'Nothing to transfer for this selection.');
      } else {
        pushToast(
          'success',
          isFa ? `${res.queuedCount} فایل در صف انتقال قرار گرفت.` : `Queued ${res.queuedCount} file(s).`,
        );
      }
      if (specificPaths) setSelectedItems(new Set());
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  const transferBatch = async (items: SyncItem[], direction: 'upload' | 'download') => {
    const filtered = items.filter(i => direction === 'upload'
      ? !i.sensitive && i.localSize !== undefined : i.remoteSize !== undefined);
    if (filtered.length === 0) {
      pushToast('info', isFa ? 'فایل مجازی برای انتقال وجود ندارد.' : 'No eligible files to transfer.');
      return;
    }
    if (!conn?.connected) await connectSite(site.id);
    if (!useAppStore.getState().connections[site.id]?.connected) return;
    if (direction === 'upload' && site.environment === 'prod') {
      const pairIds = Array.from(new Set(filtered.map((i) => i.pairId).filter((v): v is string => Boolean(v))));
      requestProdGuard(
        {
          siteId: site.id,
          mode: 'push',
          policy: site.defaultConflictPolicy,
          pairIds: pairIds.length > 0 ? pairIds : undefined,
          selectedPaths: filtered.map((i) => (i.pairId ? `${i.pairId}:${i.relativePath}` : i.relativePath)),
        },
        `${site.name} · ${filtered.length} ${isFa ? 'فایل انتخابی' : 'selected file(s)'}`,
      );
      return;
    }
    try {
      await window.remoAPI.queue.enqueue(
        filtered.map((item) => ({
          siteId: site.id,
          pairId: item.pairId,
          pairLabel: item.pairLabel,
          direction,
          relativePath: item.relativePath,
        })),
      );
      setDock(true, 'queue');
      setSelectedItems((prev) => {
        const next = new Set(prev);
        for (const item of filtered) {
          next.delete(item.pairId ? `${item.pairId}:${item.relativePath}` : item.relativePath);
        }
        return next;
      });
      pushToast(
        'success',
        isFa
          ? `${filtered.length} فایل برای ${direction === 'upload' ? 'آپلود' : 'دریافت'} در صف قرار گرفت.`
          : `Queued ${filtered.length} file(s) to ${direction}.`,
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  const handleMarkDeployed = async () => {
    if (!scan?.git.headCommit) return;
    if (!confirm(isFa ? 'این نسخه به‌عنوان منتشرشده ثبت شود؟ فایلی منتقل نمی‌شود.' : 'Mark this commit as deployed without transferring files?')) return;
    await window.remoAPI.sync.markDeployed(site.id, scan.git.headCommit);
    await useAppStore.getState().refreshSites();
    await scanSite(site.id, false);
    pushToast(
      'success',
      isFa ? 'وضعیت فعلی گیت به‌عنوان آخرین نسخه روی هاست ثبت شد.' : 'Marked current Git commit as deployed.',
    );
  };

  return (
    <div className="h-full overflow-y-auto p-5 animate-remo-in">
      <div className="mx-auto max-w-5xl space-y-5">
        {/* Clean Host Header */}
        <section className="card-elevated flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold tracking-tight">{site.name}</h1>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                  conn?.connected
                    ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                    : 'border-slate-500/30 bg-slate-500/15 text-slate-700 dark:text-slate-300'
                }`}
              >
                {conn?.connected
                  ? isFa ? '● متصل به هاست' : '● Connected'
                  : isFa ? '○ آفلاین' : '○ Offline'}
              </span>
              {site.environment === 'prod' && (
                <span className="rounded-full border border-rose-500/35 bg-rose-500/15 px-2.5 py-0.5 text-[10px] font-bold text-rose-800 dark:text-rose-300">
                  {isFa ? 'سایت اصلی (PROD)' : 'PRODUCTION'}
                </span>
              )}
            </div>
            <p className="font-mono-code mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              {site.protocol.toUpperCase()} · {site.username ? `${site.username}@` : ''}
              {site.host}:{site.port}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => openSiteModal(site)}
              className="flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition hover:bg-[var(--bg-hover)]"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              <Settings2 className="h-3.5 w-3.5" />
              {isFa ? 'تنظیمات هاست' : 'Host Settings'}
            </button>
            {conn?.connected ? (
              <button
                onClick={() => void disconnectSite(site.id)}
                className="flex h-9 items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 text-xs font-semibold text-rose-400 transition hover:bg-rose-500/20"
              >
                <Plug className="h-3.5 w-3.5" />
                {isFa ? 'قطع اتصال' : 'Disconnect'}
              </button>
            ) : (
              <button
                onClick={() => void connectSite(site.id)}
                className="flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 px-4 text-xs font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:opacity-95"
              >
                <PlugZap className="h-3.5 w-3.5" />
                {isFa ? 'اتصال به هاست' : 'Connect'}
              </button>
            )}
          </div>
        </section>

        {/* STEP 1: NO FOLDER PAIRS YET — Ask user FIRST instead of scanning whole host! */}
        {pairs.length === 0 ? (
          <section className="card-elevated rounded-3xl border border-indigo-500/25 p-8 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500/25 to-cyan-500/25 text-indigo-300">
              <FolderPlus className="h-7 w-7" />
            </div>
            <h2 className="text-lg font-bold">
              {isFa
                ? 'پوشه‌های همگام‌سازی را انتخاب کن'
                : 'Choose which folders to sync first'}
            </h2>
            <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {isFa
                ? 'یک پوشه از کامپیوتر و پوشهٔ متناظر آن روی هاست را انتخاب کن. فقط همین مسیرها بررسی می‌شوند.'
                : 'Pair a local folder with its destination on the host. Only paired folders will be scanned.'}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                onClick={() => {
                  setEditingPair(null);
                  setPairModalOpen(true);
                }}
                className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:opacity-95"
              >
                <Plus className="h-4 w-4" />
                {isFa ? 'افزودن اولین جفت پوشه' : 'Add First Folder Pair'}
              </button>
              {!conn?.connected && (
                <button
                  onClick={() => void connectSite(site.id)}
                  className="flex items-center gap-2 rounded-xl border px-5 py-3 text-sm font-medium transition hover:bg-white/5"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <PlugZap className="h-4 w-4 text-cyan-400" />
                  {isFa ? 'اتصال و مشاهده پوشه‌های هاست' : 'Connect first to browse host'}
                </button>
              )}
            </div>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-4 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              <span>{isFa ? 'مثلاً: قالب سایت ← /public_html/theme' : 'Example: Local Theme ↔ /public_html/theme'}</span>
              <span>•</span>
              <span>{isFa ? 'API ← /public_html/api' : 'Local API ↔ /public_html/api'}</span>
            </div>
          </section>
        ) : (
          <>
            {scan && (
              <div className="metrics grid grid-cols-4 gap-3">
                {([
                  ['all', isFa ? 'کل تغییرات' : 'Changes', totalChanged],
                  ['committed', isFa ? 'فایل‌های کامیت‌شده' : 'Committed files', scan.counts.committedUnsynced],
                  ['conflict', isFa ? 'تداخل‌ها' : 'Conflicts', scan.counts.conflicts],
                  ['sensitive', isFa ? 'محافظت‌شده' : 'Protected', scan.counts.sensitiveBlocked],
                ] as const).map(([key, label, count]) =>
                  <button key={key} onClick={() => onJumpToSync(key)}
                    className="card-elevated flex items-center justify-between gap-2 rounded-xl px-4 py-3 text-xs text-[var(--text-secondary)]">
                    {label}<strong className="tabular-nums text-xl">{count}</strong>
                  </button>
                )}
              </div>
            )}
            {/* Simple Action Summary Strip */}
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3" style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-sidebar)' }}>
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span className="font-semibold">
                  {totalChanged > 0
                    ? isFa
                      ? `${totalChanged} فایل نیاز به بررسی یا سینک دارد`
                      : `${totalChanged} file(s) need attention`
                    : scan?.pairSummaries.some(p => p.enabled && (p.error || !p.scanned))
                      ? isFa ? 'بررسی ناقص است' : 'Scan incomplete'
                    : scan?.remoteConnected && pairs.some(p => p.enabled)
                      ? isFa
                        ? 'همه پوشه‌های اسکن‌شده همگام هستند'
                        : 'All scanned folders are in sync'
                      : isFa
                        ? `${pairs.length} جفت پوشه آماده اسکن است`
                        : `${pairs.length} folder pair(s) ready to scan`}
                </span>
                {!conn?.connected && (
                  <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                    {isFa ? 'آفلاین (فقط تغییرات لوکال و گیت)' : 'Offline (local & Git only)'}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {pairs.length > 1 && (
                  <button
                    onClick={allExpanded ? collapseAllPairs : expandAllPairs}
                    className="flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
                    style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                  >
                    {allExpanded ? (
                      <>
                        <ChevronsDownUp className="h-3.5 w-3.5" />
                        {isFa ? 'بستن همه' : 'Collapse All'}
                      </>
                    ) : (
                      <>
                        <ChevronsUpDown className="h-3.5 w-3.5" />
                        {isFa ? 'باز کردن همه' : 'Expand All'}
                      </>
                    )}
                  </button>
                )}
                <button
                  onClick={() => {
                    setEditingPair(null);
                    setPairModalOpen(true);
                  }}
                  className="flex h-8 items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-3 text-xs font-semibold text-cyan-800 hover:bg-cyan-500/20 dark:text-cyan-300"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  {isFa ? 'افزودن پوشه جدید' : 'Add Folder Pair'}
                </button>
                <button
                  onClick={() => void scanSite(site.id, Boolean(conn?.connected))}
                  disabled={isScanning}
                  className="flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium hover:bg-[var(--bg-hover)] disabled:opacity-60"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin' : ''}`} />
                  {isScanning
                    ? isFa ? 'در حال بررسی…' : 'Scanning…'
                    : isFa ? 'اسکن همین پوشه‌ها' : 'Scan Pairs'}
                </button>
                {totalChanged > 0 && (
                  <button
                    onClick={() => onJumpToSync('all', 'push')}
                    className="flex h-8 items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-400"
                  >
                    <ArrowUpFromLine className="h-3.5 w-3.5" />
                    {isFa ? 'بررسی تغییرات' : 'Review changes'}
                  </button>
                )}
              </div>
            </section>

            {/* Optional Git helper pill if repo is detected */}
            {scan?.git.isRepo && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-500/25 bg-violet-500/10 px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-violet-800 dark:text-violet-200">
                  <GitCommitHorizontal className="h-4 w-4 text-violet-500 dark:text-violet-400" />
                  <span>
                    {isFa ? 'گیت فعال است' : 'Git active'}:{' '}
                    <span className="font-mono-code font-semibold text-violet-900 dark:text-violet-300">{scan.git.branch}</span>
                  </span>
                  {scan.counts.committedUnsynced > 0 && (
                    <span className="rounded-full bg-violet-500/20 px-2 py-0.5 text-[11px] font-bold text-violet-800 dark:text-violet-200">
                      {scan.counts.committedUnsynced}{' '}
                      {isFa ? 'فایل کامیت‌شده هنوز روی هاست نیست' : 'committed file(s) not deployed'}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {scan.counts.committedUnsynced > 0 && (
                    <button
                      onClick={() => void runSync('committed')}
                      className="rounded-lg bg-violet-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-violet-500"
                    >
                      {isFa ? 'ارسال فقط کامیت‌شده‌ها' : 'Deploy Committed Only'}
                    </button>
                  )}
                  {scan.git.headCommit && (
                    <button
                      onClick={() => void handleMarkDeployed()}
                      className="rounded-lg border border-violet-500/35 px-2.5 py-1 text-[11px] font-medium text-violet-800 hover:bg-violet-500/15 dark:text-violet-200"
                    >
                      {isFa ? 'ثبت این نسخه به‌عنوان آپلودشده' : 'Mark Current as Deployed'}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* HERO: Crystal-Clear Folder Pair Cards (click to expand & filter!) */}
            <section className="space-y-3">
              {pairs.map((pair) => (
                <FolderPairCard
                  key={pair.id}
                  pair={pair}
                  summary={scan?.pairSummaries?.find((ps) => ps.pairId === pair.id)}
                  pairItems={(scan?.items ?? []).filter((i) => i.pairId === pair.id)}
                  language={prefs.language}
                  isConnected={Boolean(conn?.connected)}
                  isScanning={isScanning}
                  isExpanded={expandedPairs.has(pair.id)}
                  selectedItems={selectedItems}
                  onToggleExpand={toggleExpand}
                  onExpandWithFilter={(id) =>
                    setExpandedPairs((prev) => new Set(prev).add(id))
                  }
                  onToggleSelectItem={toggleSelectItem}
                  onUpdateSelection={updateSelection}
                  onScanPair={(id) => void scanSite(site.id, Boolean(conn?.connected), [id])}
                  onRunSync={(mode, pairIds, specificPaths) =>
                    void runSync(mode, pairIds, specificPaths)
                  }
                  onTransferSingleFile={(item, dir) => void transferBatch([item], dir)}
                  onTransferBatch={(items, dir) => void transferBatch(items, dir)}
                  onOpenDiff={(relativePath, pairId) =>
                    void openDiff(site.id, relativePath, conn?.connected ? 'remote' : 'git', pairId)
                  }
                  onJumpToSync={onJumpToSync}
                  onToggleEnabled={(p) => void handleTogglePairEnabled(p)}
                  onEdit={(p) => {
                    setEditingPair(p);
                    setPairModalOpen(true);
                  }}
                  onDelete={(p) => void handleDeletePair(p)}
                />
              ))}
            </section>
          </>
        )}
      </div>

      {pairModalOpen && (
        <FolderPairModal
          site={site}
          initialPair={editingPair}
          onClose={() => {
            setPairModalOpen(false);
            setEditingPair(null);
          }}
          onSave={handleSavePair}
        />
      )}
    </div>
  );
}
