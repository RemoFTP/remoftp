import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Eye,
  FileUp,
  Folder,
  FolderGit2,
  GitCommitHorizontal,
  ListChecks,
  Plug,
  PlugZap,
  Plus,
  RefreshCw,
  Settings2,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { getDict } from '../i18n';
import { useAppStore } from '../store/useAppStore';
import type { SyncMode } from '../types/api';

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
    openSiteModal,
    setImportModalOpen,
    pushToast,
    setDock,
    requestProdGuard,
  } = useAppStore();
  const t = getDict(prefs.language);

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
  const counts = scan?.counts;

  const runQuickSync = async (mode: SyncMode) => {
    if (!conn?.connected) {
      pushToast('info', prefs.language === 'fa' ? 'در حال اتصال به هاست…' : 'Connecting to host first…');
      await connectSite(site.id);
      await scanSite(site.id, false);
    }
    const req = {
      siteId: site.id,
      mode,
      policy: site.defaultConflictPolicy,
      updateDeployedCommit: mode === 'committed',
    };
    if (site.environment === 'prod' && mode !== 'pull') {
      requestProdGuard(
        req,
        `${site.name} · ${t.sync.modes[mode]} · ${t.sync.policies[site.defaultConflictPolicy]}`,
      );
      return;
    }
    try {
      const res = await window.remoAPI.sync.execute(req);
      setDock(true, 'queue');
      pushToast(
        'success',
        prefs.language === 'fa'
          ? `${res.queuedCount} فایل به صف انتقال اضافه شد.`
          : `Queued ${res.queuedCount} transfer(s).`,
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  const handleMarkDeployed = async () => {
    if (!scan?.git.headCommit) return;
    await window.remoAPI.sync.markDeployed(site.id, scan.git.headCommit);
    await useAppStore.getState().refreshSites();
    await scanSite(site.id, false);
    pushToast(
      'success',
      prefs.language === 'fa'
        ? `کامیت ${scan.git.headShort} به‌عنوان دیپلوی‌شده ثبت شد.`
        : `Marked ${scan.git.headShort} as deployed.`,
    );
  };

  const kpiCards = [
    {
      key: 'committed',
      label: t.overview.stats.committed,
      value: counts?.committedUnsynced ?? 0,
      accent: 'text-violet-400 bg-violet-500/10 border-violet-500/20',
      filter: 'committed',
    },
    {
      key: 'modified',
      label: t.overview.stats.modified,
      value: counts?.localModified ?? 0,
      accent: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
      filter: 'modified',
    },
    {
      key: 'new',
      label: t.overview.stats.newLocal,
      value: counts?.localNew ?? 0,
      accent: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
      filter: 'new',
    },
    {
      key: 'remote',
      label: t.overview.stats.remote,
      value: counts?.remoteChanged ?? 0,
      accent: 'text-sky-400 bg-sky-500/10 border-sky-500/20',
      filter: 'remote',
    },
    {
      key: 'conflict',
      label: t.overview.stats.conflicts,
      value: counts?.conflicts ?? 0,
      accent: 'text-rose-400 bg-rose-500/10 border-rose-500/20',
      filter: 'conflict',
    },
    {
      key: 'deleted',
      label: t.overview.stats.deleted,
      value: counts?.deleted ?? 0,
      accent: 'text-slate-300 bg-slate-500/10 border-slate-500/20',
      filter: 'deleted',
    },
  ];

  return (
    <div className="h-full overflow-y-auto p-5 animate-remo-in">
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Host Hero Bar */}
        <section className="card-elevated flex flex-wrap items-center justify-between gap-4 rounded-2xl p-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold tracking-tight">{site.name}</h1>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
                  site.environment === 'prod'
                    ? 'border-rose-500/30 bg-rose-500/15 text-rose-400'
                    : site.environment === 'staging'
                      ? 'border-amber-500/30 bg-amber-500/15 text-amber-400'
                      : 'border-emerald-500/30 bg-emerald-500/15 text-emerald-400'
                }`}
              >
                {site.environment}
              </span>
              <span className="font-mono-code rounded-md px-2 py-0.5 text-[11px]" style={{ background: 'var(--bg-surface-2)', color: 'var(--text-secondary)' }}>
                {site.protocol.toUpperCase()} · {site.host}:{site.port}
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs" style={{ color: 'var(--text-muted)' }}>
              <span className="font-mono-code truncate max-w-[340px]" title={site.localRoot}>
                {site.localRoot || '—'}
              </span>
              <span>↔</span>
              <span className="font-mono-code truncate max-w-[260px]" title={site.remoteRoot}>
                {site.remoteRoot}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => openSiteModal(site)}
              className="flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition hover:bg-white/5"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              <Settings2 className="h-3.5 w-3.5" />
              {t.overview.editHost}
            </button>
            <button
              onClick={() => void scanSite(site.id, Boolean(conn?.connected))}
              disabled={isScanning}
              className="flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition hover:bg-white/5 disabled:opacity-60"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin' : ''}`} />
              {isScanning ? t.overview.scanning : t.overview.rescan}
            </button>
            {conn?.connected ? (
              <button
                onClick={() => void disconnectSite(site.id)}
                className="flex h-9 items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 text-xs font-semibold text-rose-400 transition hover:bg-rose-500/20"
              >
                <Plug className="h-3.5 w-3.5" />
                {t.overview.disconnect}
              </button>
            ) : (
              <button
                onClick={() => void connectSite(site.id)}
                className="flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 px-4 text-xs font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:opacity-95"
              >
                <PlugZap className="h-3.5 w-3.5" />
                {t.overview.connectNow}
              </button>
            )}
          </div>
        </section>

        {/* Offline banner */}
        {!conn?.connected && (
          <div className="flex items-center gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-300">
            <Plug className="h-4 w-4 shrink-0" />
            <span>{t.overview.offlineBanner}</span>
          </div>
        )}

        {/* Sensitive files shield banner */}
        {(counts?.sensitiveBlocked ?? 0) > 0 && (
          <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-400">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>
              <strong className="tabular-nums">{counts!.sensitiveBlocked}</strong> {t.overview.sensitiveNotice}
            </span>
          </div>
        )}

        {/* KPI Cards */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {kpiCards.map((card) => (
            <button
              key={card.key}
              onClick={() => onJumpToSync(card.filter)}
              className={`rounded-2xl border p-3.5 text-start transition hover:-translate-y-0.5 ${card.accent}`}
            >
              <div className="tabular-nums text-2xl font-bold">{card.value}</div>
              <div className="mt-1 text-[11px] font-medium opacity-85">{card.label}</div>
            </button>
          ))}
        </section>

        {/* One-Click Actions */}
        <section className="card-elevated rounded-2xl p-4">
          <div className="mb-3 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
            {t.overview.quickActions}
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              onClick={() => void runQuickSync('push')}
              className="flex items-center gap-2 rounded-xl bg-indigo-500 px-4 py-2.5 text-xs font-semibold text-white shadow-md shadow-indigo-500/25 transition hover:bg-indigo-400"
            >
              <ArrowUpFromLine className="h-4 w-4" />
              {t.overview.pushAll}
            </button>
            <button
              onClick={() => void runQuickSync('pull')}
              className="flex items-center gap-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-xs font-semibold text-sky-400 transition hover:bg-sky-500/20"
            >
              <ArrowDownToLine className="h-4 w-4" />
              {t.overview.pullAll}
            </button>
            <button
              onClick={() => void runQuickSync('committed')}
              disabled={!scan?.git.isRepo}
              className="flex items-center gap-2 rounded-xl border border-violet-500/30 bg-violet-500/10 px-4 py-2.5 text-xs font-semibold text-violet-300 transition hover:bg-violet-500/20 disabled:opacity-40"
            >
              <GitCommitHorizontal className="h-4 w-4" />
              {t.overview.deployCommitted}
            </button>
            <button
              onClick={() => onJumpToSync('all')}
              className="flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium transition hover:bg-white/5"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <ListChecks className="h-4 w-4 text-emerald-400" />
              {t.overview.reviewPick}
            </button>
            <button
              onClick={() => onJumpToSync('all', 'push')}
              className="flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium transition hover:bg-white/5"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              <Eye className="h-4 w-4" />
              {t.overview.dryRun}
            </button>
          </div>
        </section>

        <div className="grid gap-4 lg:grid-cols-3">
          {/* Folder Breakdown */}
          <section className="card-elevated rounded-2xl p-4 lg:col-span-2">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold">{t.overview.folderBreakdown}</h2>
              <span className="tabular-nums text-xs" style={{ color: 'var(--text-muted)' }}>
                {counts?.totalChanged ?? 0} {t.sidebar.changes}
              </span>
            </div>

            {!scan || scan.folders.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-xl py-10 text-center" style={{ background: 'var(--bg-surface-2)' }}>
                <CheckCircle2 className="mb-2 h-8 w-8 text-emerald-400" />
                <p className="text-sm font-semibold">{t.overview.allCleanTitle}</p>
                <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                  {t.overview.allCleanSub}
                </p>
              </div>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto pe-1">
                {scan.folders.map((folder) => (
                  <button
                    key={folder.folder}
                    onClick={() => onJumpToSync('all')}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-start transition hover:border-indigo-400/40"
                    style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface-2)' }}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Folder className="h-4 w-4 shrink-0 text-indigo-400" />
                      <span className="font-mono-code truncate text-xs font-medium">{folder.folder}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5 text-[10px] font-semibold tabular-nums">
                      {folder.committedUnsynced > 0 && (
                        <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-violet-300">
                          {folder.committedUnsynced} git
                        </span>
                      )}
                      {folder.localModified > 0 && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-300">
                          {folder.localModified} mod
                        </span>
                      )}
                      {folder.localNew > 0 && (
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-emerald-300">
                          {folder.localNew} new
                        </span>
                      )}
                      {folder.remoteChanged > 0 && (
                        <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-sky-300">
                          {folder.remoteChanged} host
                        </span>
                      )}
                      {folder.conflicts > 0 && (
                        <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-rose-300">
                          {folder.conflicts} !
                        </span>
                      )}
                      <span className="ms-1 rounded-full bg-white/10 px-2 py-0.5 text-[11px]">
                        {folder.totalChanged}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Git Status Card */}
          <section className="card-elevated rounded-2xl p-4">
            <div className="mb-3 flex items-center gap-2">
              <FolderGit2 className="h-4 w-4 text-violet-400" />
              <h2 className="text-sm font-semibold">{t.overview.gitCardTitle}</h2>
            </div>

            {!scan?.git.isRepo ? (
              <p className="rounded-xl p-3.5 text-xs leading-relaxed" style={{ background: 'var(--bg-surface-2)', color: 'var(--text-muted)' }}>
                {t.overview.noGitRepo}
              </p>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="rounded-xl p-3" style={{ background: 'var(--bg-surface-2)' }}>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-muted)' }}>Branch</span>
                    <span className="font-mono-code font-semibold text-violet-400">{scan.git.branch}</span>
                  </div>
                  {scan.git.headShort && (
                    <div className="mt-2">
                      <div className="flex items-center justify-between">
                        <span style={{ color: 'var(--text-muted)' }}>HEAD</span>
                        <span className="font-mono-code text-cyan-400">{scan.git.headShort}</span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {scan.git.headMessage}
                      </p>
                    </div>
                  )}
                </div>

                <div className="rounded-xl p-3" style={{ background: 'var(--bg-surface-2)' }}>
                  <div className="flex items-center justify-between">
                    <span style={{ color: 'var(--text-muted)' }}>{t.overview.lastDeployed}</span>
                    <span className="font-mono-code text-[11px]">
                      {site.lastDeployedCommit ? site.lastDeployedCommit.slice(0, 7) : t.overview.notSet}
                    </span>
                  </div>
                  {scan.git.commitsBehindDeploy > 0 && (
                    <div className="mt-1.5 text-[11px] font-medium text-violet-300">
                      {scan.git.commitsBehindDeploy} {t.overview.commitsAhead}
                    </div>
                  )}
                </div>

                {scan.git.headCommit && (
                  <button
                    onClick={() => void handleMarkDeployed()}
                    className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-violet-500/30 bg-violet-500/10 py-2 text-xs font-semibold text-violet-300 transition hover:bg-violet-500/20"
                  >
                    <GitCommitHorizontal className="h-3.5 w-3.5" />
                    {t.overview.markCurrentDeployed}
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
