import { useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Cloud,
  Edit3,
  FileDiff,
  FileUp,
  FolderPlus,
  GitCommitHorizontal,
  Laptop,
  ListChecks,
  Plug,
  PlugZap,
  Plus,
  RefreshCw,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react';
import { getDict } from '../i18n';
import { useAppStore } from '../store/useAppStore';
import type { FolderPair, SyncItem, SyncMode } from '../types/api';
import { formatBytes } from '../utils/format';
import { getHumanItemMeta } from '../utils/humanStatus';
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

  const site = sites.find((s) => s.id === activeSiteId);

  if (!site) {
    return (
      <div className="flex h-full items-center justify-center p-8 animate-remo-in">
        <div className="max-w-xl text-center">
          <div
            className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl shadow-lg"
            style={{ background: 'linear-gradient(135deg, #6366f1 0%, #22d3ee 100%)' }}
          >
            <ShieldCheck className="h-8 w-8 text-white" strokeWidth={2} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">{t.overview.welcomeTitle}</h1>
          <p className="mt-2 text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {t.overview.welcomeSub}
          </p>
          <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{t.motto}</span>
          </div>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => openSiteModal(null)}
              className="flex items-center gap-2 rounded-xl bg-indigo-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:bg-indigo-400"
            >
              <Plus className="h-4 w-4" />
              {t.sidebar.addHost}
            </button>
            <button
              onClick={() => setImportModalOpen(true)}
              className="card-elevated flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-medium transition hover:border-indigo-400/40"
            >
              <FileUp className="h-4 w-4 text-cyan-400" />
              {t.sidebar.importFz}
            </button>
          </div>
        </div>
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

  const handleSavePair = async (pair: FolderPair) => {
    const exists = pairs.some((p) => p.id === pair.id);
    const nextPairs = exists ? pairs.map((p) => (p.id === pair.id ? pair : p)) : [...pairs, pair];
    await saveFolderPairs(site.id, nextPairs);
    setExpandedPairs((prev) => new Set(prev).add(pair.id));
    // Auto-scan only this newly added/edited pair if connected (or locally if offline)
    await scanSite(site.id, false);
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
  };

  const runSync = async (mode: SyncMode, pairIds?: string[], specificPaths?: string[]) => {
    if (!conn?.connected) {
      await connectSite(site.id);
    }
    if (!scans[site.id] || scans[site.id].pairSummaries.length === 0) {
      await scanSite(site.id, false, pairIds);
    }
    const req = {
      siteId: site.id,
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

  const transferSingleFile = async (item: SyncItem, direction: 'upload' | 'download') => {
    if (!conn?.connected) await connectSite(site.id);
    await window.remoAPI.queue.enqueue([
      {
        siteId: site.id,
        pairId: item.pairId,
        pairLabel: item.pairLabel,
        direction,
        relativePath: item.relativePath,
      },
    ]);
    setDock(true, 'queue');
    pushToast(
      'success',
      isFa
        ? `${direction === 'upload' ? 'آپلود' : 'دریافت'} «${item.relativePath.split('/').pop()}» شروع شد.`
        : `${direction === 'upload' ? 'Uploading' : 'Downloading'} ${item.relativePath.split('/').pop()}`,
    );
  };

  const handleMarkDeployed = async () => {
    if (!scan?.git.headCommit) return;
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
                    ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-500/30 bg-slate-500/15 text-slate-300'
                }`}
              >
                {conn?.connected
                  ? isFa ? '● متصل به هاست' : '● Connected'
                  : isFa ? '○ آفلاین' : '○ Offline'}
              </span>
              {site.environment === 'prod' && (
                <span className="rounded-full border border-rose-500/35 bg-rose-500/15 px-2.5 py-0.5 text-[10px] font-bold text-rose-300">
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
              className="flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition hover:bg-white/5"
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
                ? 'اول انتخاب کن کدام پوشه‌ها با هم سینک شوند'
                : 'Choose which folders to sync first'}
            </h2>
            <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {isFa
                ? 'برای اینکه کل هاست الکی اسکن نشود و نتیجه کاملاً واضح و سریع باشد، مشخص کن مثلاً کدام پوشه روی کامپیوتر شما باید با کدام پوشه روی هاست همگام شود. هر چندتا جفت پوشه که بخواهی می‌توانی اضافه کنی.'
                : 'Instead of blindly scanning your entire server, map the exact local folder(s) you work on to their matching remote folder(s). Fast, crystal-clear, and bandwidth-friendly.'}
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
                  {isFa ? 'اول وصل شو تا پوشه‌های هاست را ببینم' : 'Connect first to browse host'}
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
            {/* Simple Action Summary Strip */}
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3" style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-sidebar)' }}>
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span className="font-semibold">
                  {totalChanged > 0
                    ? isFa
                      ? `${totalChanged} فایل نیاز به بررسی یا سینک دارد`
                      : `${totalChanged} file(s) need attention`
                    : scan
                      ? isFa
                        ? 'همه پوشه‌های اسکن‌شده همگام هستند'
                        : 'All scanned folders are in sync'
                      : isFa
                        ? `${pairs.length} جفت پوشه آماده اسکن است`
                        : `${pairs.length} folder pair(s) ready to scan`}
                </span>
                {!conn?.connected && (
                  <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-medium text-amber-300">
                    {isFa ? 'آفلاین (فقط تغییرات لوکال و گیت)' : 'Offline (local & Git only)'}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => {
                    setEditingPair(null);
                    setPairModalOpen(true);
                  }}
                  className="flex h-8 items-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  {isFa ? 'افزودن پوشه جدید' : 'Add Folder Pair'}
                </button>
                <button
                  onClick={() => void scanSite(site.id, Boolean(conn?.connected))}
                  disabled={isScanning}
                  className="flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium hover:bg-white/5 disabled:opacity-60"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin' : ''}`} />
                  {isScanning
                    ? isFa ? 'در حال بررسی…' : 'Scanning…'
                    : isFa ? 'اسکن همین پوشه‌ها' : 'Scan Pairs'}
                </button>
                {totalChanged > 0 && (
                  <button
                    onClick={() => void runSync('push')}
                    className="flex h-8 items-center gap-1.5 rounded-lg bg-indigo-500 px-3.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-400"
                  >
                    <ArrowUpFromLine className="h-3.5 w-3.5" />
                    {isFa ? 'سینک همه تغییرات' : 'Sync All Changes'}
                  </button>
                )}
              </div>
            </section>

            {/* Optional Git helper pill if repo is detected */}
            {scan?.git.isRepo && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-violet-500/25 bg-violet-500/8 px-4 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2 text-violet-200">
                  <GitCommitHorizontal className="h-4 w-4 text-violet-400" />
                  <span>
                    {isFa ? 'گیت فعال است' : 'Git active'}:{' '}
                    <span className="font-mono-code text-violet-300">{scan.git.branch}</span>
                  </span>
                  {scan.counts.committedUnsynced > 0 && (
                    <span className="rounded-full bg-violet-500/25 px-2 py-0.5 text-[11px] font-bold text-violet-200">
                      {scan.counts.committedUnsynced}{' '}
                      {isFa ? 'فایل کامیت‌شده هنوز روی هاست نیست' : 'committed file(s) not deployed'}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {scan.counts.committedUnsynced > 0 && (
                    <button
                      onClick={() => void runSync('committed')}
                      className="rounded-lg bg-violet-500 px-3 py-1 text-[11px] font-semibold text-white hover:bg-violet-400"
                    >
                      {isFa ? 'ارسال فقط کامیت‌شده‌ها' : 'Deploy Committed Only'}
                    </button>
                  )}
                  {scan.git.headCommit && (
                    <button
                      onClick={() => void handleMarkDeployed()}
                      className="rounded-lg border border-violet-400/30 px-2.5 py-1 text-[11px] text-violet-200 hover:bg-violet-500/20"
                    >
                      {isFa ? 'ثبت این نسخه به‌عنوان آپلودشده' : 'Mark Current as Deployed'}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* HERO: Crystal-Clear Folder Pair Cards (click to expand files!) */}
            <section className="space-y-3">
              {pairs.map((pair) => {
                const summary = scan?.pairSummaries?.find((ps) => ps.pairId === pair.id);
                const pairItems = (scan?.items ?? []).filter((i) => i.pairId === pair.id);
                const isExpanded = expandedPairs.has(pair.id);
                const changed = summary?.totalChanged ?? pairItems.length;
                const selectedInPair = pairItems.filter((i) =>
                  selectedItems.has(`${pair.id}:${i.relativePath}`),
                );

                return (
                  <div
                    key={pair.id}
                    className={`card-elevated overflow-hidden rounded-2xl transition-all ${
                      !pair.enabled ? 'opacity-55' : ''
                    }`}
                  >
                    {/* Card Header */}
                    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <button
                        onClick={() => toggleExpand(pair.id)}
                        className="flex min-w-0 flex-1 items-start gap-3 text-start"
                      >
                        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-300">
                          {isExpanded ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold">{pair.label}</span>
                            {summary?.error ? (
                              <span className="rounded-full border border-rose-500/30 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-300">
                                {summary.error}
                              </span>
                            ) : !summary?.scanned ? (
                              <span className="rounded-full bg-slate-500/15 px-2.5 py-0.5 text-[11px] text-slate-300">
                                {isFa ? 'هنوز اسکن نشده' : 'Not scanned yet'}
                              </span>
                            ) : changed === 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                                <CheckCircle2 className="h-3 w-3" />
                                {isFa ? 'همه‌چیز همگام است' : 'Everything is synced'}
                              </span>
                            ) : (
                              <span className="rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-300">
                                {isFa
                                  ? `${changed} فایل تغییر کرده — برای دیدن کلیک کن`
                                  : `${changed} file(s) changed — click to review`}
                              </span>
                            )}
                          </div>

                          {/* Clear visual mapping line */}
                          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            <span className="inline-flex min-w-0 items-center gap-1 rounded-md px-2 py-0.5" style={{ background: 'var(--bg-surface-2)' }}>
                              <Laptop className="h-3 w-3 shrink-0 text-indigo-400" />
                              <span className="font-mono-code truncate max-w-[260px]" title={pair.localPath}>
                                {pair.localPath}
                              </span>
                            </span>
                            <ArrowLeftRight className="h-3 w-3 shrink-0 opacity-60" />
                            <span className="inline-flex min-w-0 items-center gap-1 rounded-md px-2 py-0.5" style={{ background: 'var(--bg-surface-2)' }}>
                              <Cloud className="h-3 w-3 shrink-0 text-cyan-400" />
                              <span className="font-mono-code truncate max-w-[220px]" title={pair.remotePath}>
                                {pair.remotePath}
                              </span>
                            </span>
                          </div>

                          {/* Plain-language breakdown pills */}
                          {summary?.scanned && changed > 0 && (
                            <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] font-semibold">
                              {summary.committedUnsynced > 0 && (
                                <span className="rounded-md bg-violet-500/15 px-2 py-0.5 text-violet-300">
                                  {summary.committedUnsynced} {isFa ? 'کامیت شده' : 'committed'}
                                </span>
                              )}
                              {summary.localModified > 0 && (
                                <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-amber-300">
                                  {summary.localModified} {isFa ? 'ویرایش‌شده در کامپیوتر' : 'changed locally'}
                                </span>
                              )}
                              {summary.localNew > 0 && (
                                <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-emerald-300">
                                  {summary.localNew} {isFa ? 'فایل جدید' : 'new files'}
                                </span>
                              )}
                              {summary.remoteChanged > 0 && (
                                <span className="rounded-md bg-sky-500/15 px-2 py-0.5 text-sky-300">
                                  {summary.remoteChanged} {isFa ? 'جدیدتر روی هاست' : 'newer on host'}
                                </span>
                              )}
                              {summary.conflicts > 0 && (
                                <span className="rounded-md bg-rose-500/15 px-2 py-0.5 text-rose-300">
                                  {summary.conflicts} {isFa ? 'تداخل دوطرفه' : 'conflicts'}
                                </span>
                              )}
                              {summary.sensitiveBlocked > 0 && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-0.5 text-emerald-400">
                                  <ShieldAlert className="h-2.5 w-2.5" />
                                  {summary.sensitiveBlocked} {isFa ? 'محافظت‌شده (.env/کلید)' : 'protected'}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </button>

                      {/* One-click per-folder actions */}
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <button
                          onClick={() => void scanSite(site.id, Boolean(conn?.connected), [pair.id])}
                          disabled={isScanning}
                          title={isFa ? 'اسکن فقط این پوشه' : 'Scan only this folder'}
                          className="flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium hover:bg-white/5"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <RefreshCw className={`h-3 w-3 ${isScanning ? 'animate-spin' : ''}`} />
                          {isFa ? 'اسکن' : 'Scan'}
                        </button>
                        {summary && summary.remoteChanged > 0 && (
                          <button
                            onClick={() => void runSync('pull', [pair.id])}
                            className="flex h-8 items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/20"
                          >
                            <ArrowDownToLine className="h-3 w-3" />
                            {isFa ? 'دریافت از هاست' : 'Pull'}
                          </button>
                        )}
                        <button
                          onClick={() => void runSync('push', [pair.id])}
                          disabled={summary?.scanned && changed === 0}
                          className="flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-500 to-cyan-500 px-3 text-[11px] font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-40"
                        >
                          <ArrowUpFromLine className="h-3.5 w-3.5" />
                          {isFa ? 'سینک فقط این پوشه' : 'Sync This Folder'}
                        </button>
                        <button
                          onClick={() => void handleTogglePairEnabled(pair)}
                          title={pair.enabled ? (isFa ? 'موقتاً غیرفعال کن' : 'Disable pair') : (isFa ? 'فعال کن' : 'Enable pair')}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border text-[10px] hover:bg-white/5"
                          style={{ borderColor: 'var(--border-subtle)', color: pair.enabled ? '#34d399' : 'var(--text-muted)' }}
                        >
                          {pair.enabled ? '●' : '○'}
                        </button>
                        <button
                          onClick={() => {
                            setEditingPair(pair);
                            setPairModalOpen(true);
                          }}
                          title={isFa ? 'ویرایش این جفت' : 'Edit pair'}
                          className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/10"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => void handleDeletePair(pair)}
                          title={isFa ? 'حذف این جفت' : 'Delete pair'}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-rose-400/75 hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Expanded Inline File List */}
                    {isExpanded && (
                      <div className="border-t" style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface-2)' }}>
                        {pairItems.length === 0 ? (
                          <div className="px-5 py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                            {summary?.scanned
                              ? isFa
                                ? 'هیچ تغییری در این پوشه وجود ندارد — همه‌چیز با هاست هماهنگ است.'
                                : 'No differences found in this folder.'
                              : isFa
                                ? 'روی دکمه «اسکن» بزن تا فایل‌های تغییرکرده این پوشه نمایش داده شوند.'
                                : 'Click "Scan" to check changes inside this folder.'}
                          </div>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-[11px]" style={{ borderColor: 'var(--border-subtle)' }}>
                              <div className="flex items-center gap-3">
                                <button
                                  onClick={() =>
                                    setSelectedItems((prev) => {
                                      const next = new Set(prev);
                                      const allChecked = pairItems.every((i) => next.has(`${pair.id}:${i.relativePath}`));
                                      for (const i of pairItems) {
                                        const k = `${pair.id}:${i.relativePath}`;
                                        if (allChecked) next.delete(k);
                                        else next.add(k);
                                      }
                                      return next;
                                    })
                                  }
                                  className="text-indigo-400 hover:underline"
                                >
                                  {isFa ? 'انتخاب / لغو همه' : 'Toggle All'}
                                </button>
                                <button
                                  onClick={() => onJumpToSync('all')}
                                  className="inline-flex items-center gap-1 hover:underline"
                                  style={{ color: 'var(--text-secondary)' }}
                                >
                                  <ListChecks className="h-3 w-3" />
                                  {isFa ? 'مشاهده با فیلترها و Dry Run' : 'Open advanced sync view'}
                                </button>
                              </div>
                              {selectedInPair.length > 0 && (
                                <button
                                  onClick={() =>
                                    void runSync(
                                      'push',
                                      [pair.id],
                                      selectedInPair.map((i) => `${pair.id}:${i.relativePath}`),
                                    )
                                  }
                                  className="rounded-lg bg-indigo-500 px-3 py-1 text-[11px] font-semibold text-white hover:bg-indigo-400"
                                >
                                  {isFa
                                    ? `سینک انتخاب‌شده‌ها (${selectedInPair.length})`
                                    : `Sync Selected (${selectedInPair.length})`}
                                </button>
                              )}
                            </div>

                            <div className="max-h-80 overflow-y-auto divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                              {pairItems.map((item) => {
                                const key = `${pair.id}:${item.relativePath}`;
                                const checked = selectedItems.has(key);
                                const meta = getHumanItemMeta(item, prefs.language);
                                const isRemoteSide =
                                  item.status === 'remote-new' || item.status === 'remote-modified';
                                return (
                                  <div
                                    key={key}
                                    className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs transition hover:bg-white/5 ${
                                      checked ? 'bg-indigo-500/10' : ''
                                    }`}
                                  >
                                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                                      <button onClick={() => toggleSelectItem(key)} className="mt-0.5 shrink-0 text-indigo-400">
                                        {checked ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5 opacity-45" />}
                                      </button>
                                      <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="font-mono-code truncate font-semibold">{item.relativePath}</span>
                                          <span className={`shrink-0 rounded-full border px-2 py-px text-[10px] font-semibold ${meta.pillClass}`}>
                                            {meta.badge}
                                          </span>
                                          {item.sensitive && (
                                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-px text-[10px] font-semibold text-emerald-300">
                                              <ShieldAlert className="h-2.5 w-2.5" />
                                              {isFa ? 'محافظت‌شده' : 'Shielded'}
                                            </span>
                                          )}
                                        </div>
                                        <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                          {meta.sentence}
                                        </p>
                                      </div>
                                    </div>

                                    <div className="flex shrink-0 items-center gap-2">
                                      <span className="tabular-nums hidden text-[10px] sm:inline" style={{ color: 'var(--text-muted)' }}>
                                        {formatBytes(isRemoteSide ? item.remoteSize : item.localSize)}
                                      </span>
                                      <button
                                        onClick={() =>
                                          void openDiff(site.id, item.relativePath, conn?.connected ? 'remote' : 'git', pair.id)
                                        }
                                        className="flex h-7 items-center gap-1 rounded-lg border px-2 text-[10px] font-medium hover:border-cyan-400/50 hover:text-cyan-300"
                                        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                                      >
                                        <FileDiff className="h-3 w-3" />
                                        {isFa ? 'مقایسه' : 'Diff'}
                                      </button>
                                      <button
                                        disabled={item.sensitive && !isRemoteSide}
                                        onClick={() =>
                                          void transferSingleFile(item, isRemoteSide ? 'download' : 'upload')
                                        }
                                        className={`flex h-7 items-center gap-1 rounded-lg px-2.5 text-[10px] font-semibold transition disabled:opacity-35 ${
                                          isRemoteSide
                                            ? 'bg-sky-500/15 text-sky-300 hover:bg-sky-500/25'
                                            : 'bg-indigo-500/20 text-indigo-300 hover:bg-indigo-500/30'
                                        }`}
                                      >
                                        {isRemoteSide ? (
                                          <>
                                            <ArrowDownToLine className="h-3 w-3" />
                                            {isFa ? 'دریافت' : 'Pull'}
                                          </>
                                        ) : (
                                          <>
                                            <ArrowUpFromLine className="h-3 w-3" />
                                            {isFa ? 'آپلود' : 'Push'}
                                          </>
                                        )}
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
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
