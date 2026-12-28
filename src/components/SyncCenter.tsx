import { useMemo, useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Eye,
  FileDiff,
  Folder,
  Play,
  RefreshCw,
  ShieldAlert,
  Square,
  X,
} from 'lucide-react';
import { getDict } from '../i18n';
import { useAppStore } from '../store/useAppStore';
import type { ConflictPolicy, SyncItem, SyncMode, SyncPlanResult } from '../types/api';
import { formatBytes, formatTime } from '../utils/format';

interface Props {
  initialFilter?: string;
  initialMode?: SyncMode;
}

const STATUS_BADGE: Record<SyncItem['status'], string> = {
  'committed-unsynced': 'bg-violet-500/20 text-violet-300 border-violet-500/30',
  'local-modified': 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  'local-new': 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  'remote-modified': 'bg-sky-500/20 text-sky-300 border-sky-500/30',
  'remote-new': 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30',
  conflict: 'bg-rose-500/20 text-rose-300 border-rose-500/30',
  'local-deleted': 'bg-slate-500/25 text-slate-300 border-slate-500/30',
  'remote-deleted': 'bg-slate-500/25 text-slate-300 border-slate-500/30',
  synced: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
};

export function SyncCenter({ initialFilter = 'all', initialMode }: Props) {
  const {
    prefs,
    sites,
    activeSiteId,
    scans,
    scanningSites,
    connections,
    scanSite,
    connectSite,
    openDiff,
    setDock,
    pushToast,
    requestProdGuard,
  } = useAppStore();
  const t = getDict(prefs.language);

  const site = sites.find((s) => s.id === activeSiteId);
  const scan = activeSiteId ? scans[activeSiteId] : undefined;
  const conn = activeSiteId ? connections[activeSiteId] : undefined;

  const [filter, setFilter] = useState(initialFilter);
  const [mode, setMode] = useState<SyncMode>(initialMode ?? 'push');
  const [policy, setPolicy] = useState<ConflictPolicy>(site?.defaultConflictPolicy ?? 'newer');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
  const [includeSensitive, setIncludeSensitive] = useState(false);
  const [markDeployedAfter, setMarkDeployedAfter] = useState(mode === 'committed');
  const [dryRunPlan, setDryRunPlan] = useState<SyncPlanResult | null>(null);

  const filteredItems = useMemo(() => {
    const items = scan?.items ?? [];
    return items.filter((i) => {
      if (filter === 'all') return true;
      if (filter === 'committed') return i.status === 'committed-unsynced';
      if (filter === 'modified') return i.status === 'local-modified';
      if (filter === 'new') return i.status === 'local-new';
      if (filter === 'remote') return i.status === 'remote-new' || i.status === 'remote-modified';
      if (filter === 'conflict') return i.status === 'conflict';
      if (filter === 'deleted') return i.status === 'local-deleted' || i.status === 'remote-deleted';
      return true;
    });
  }, [scan, filter]);

  const groupedByFolder = useMemo(() => {
    const map = new Map<string, SyncItem[]>();
    for (const item of filteredItems) {
      if (!map.has(item.folder)) map.set(item.folder, []);
      map.get(item.folder)!.push(item);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [filteredItems]);

  if (!site) {
    return (
      <div className="flex h-full items-center justify-center text-sm" style={{ color: 'var(--text-muted)' }}>
        {t.sidebar.noHosts}
      </div>
    );
  }

  const toggleItem = (rel: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(rel)) next.delete(rel);
      else next.add(rel);
      return next;
    });
  };

  const toggleFolderSelect = (items: SyncItem[]) => {
    setSelected((prev) => {
      const next = new Set(prev);
      const allSelected = items.every((i) => next.has(i.relativePath));
      for (const i of items) {
        if (allSelected) next.delete(i.relativePath);
        else next.add(i.relativePath);
      }
      return next;
    });
  };

  const toggleFolderCollapse = (folder: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folder)) next.delete(folder);
      else next.add(folder);
      return next;
    });
  };

  const buildRequest = (dryRun: boolean) => ({
    siteId: site.id,
    mode,
    policy,
    selectedPaths: selected.size > 0 ? Array.from(selected) : undefined,
    dryRun,
    includeSensitive,
    updateDeployedCommit: markDeployedAfter && Boolean(scan?.git.headCommit),
  });

  const handlePreview = async () => {
    try {
      const plan = await window.remoAPI.sync.plan(buildRequest(true));
      setDryRunPlan(plan);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  const handleExecute = async () => {
    if (!conn?.connected) {
      await connectSite(site.id);
    }
    const req = buildRequest(false);
    setDryRunPlan(null);
    if (site.environment === 'prod' && mode !== 'pull') {
      requestProdGuard(
        req,
        `${site.name} · ${t.sync.modes[mode]} · ${selected.size > 0 ? `${selected.size} selected` : 'ALL'}`,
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
      setSelected(new Set());
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  const filters: Array<{ key: string; label: string }> = [
    { key: 'all', label: t.sync.filters.all },
    { key: 'committed', label: t.sync.filters.committed },
    { key: 'modified', label: t.sync.filters.modified },
    { key: 'new', label: t.sync.filters.new },
    { key: 'remote', label: t.sync.filters.remote },
    { key: 'conflict', label: t.sync.filters.conflict },
    { key: 'deleted', label: t.sync.filters.deleted },
  ];

  return (
    <div className="flex h-full flex-col gap-3 p-4 animate-remo-in">
      {/* Controls bar */}
      <div className="card-elevated flex flex-wrap items-end gap-3 rounded-2xl p-3.5">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>
            {t.sync.modeLabel}
          </span>
          <select
            value={mode}
            onChange={(e) => {
              const m = e.target.value as SyncMode;
              setMode(m);
              if (m === 'committed') setMarkDeployedAfter(true);
            }}
            className="h-8 rounded-lg border px-2.5 text-xs font-medium outline-none"
            style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            {(Object.keys(t.sync.modes) as SyncMode[]).map((m) => (
              <option key={m} value={m}>
                {t.sync.modes[m]}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>
            {t.sync.policyLabel}
          </span>
          <select
            value={policy}
            onChange={(e) => setPolicy(e.target.value as ConflictPolicy)}
            className="h-8 rounded-lg border px-2.5 text-xs font-medium outline-none"
            style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }}
          >
            {(Object.keys(t.sync.policies) as ConflictPolicy[]).map((p) => (
              <option key={p} value={p}>
                {t.sync.policies[p]}
              </option>
            ))}
          </select>
        </label>

        <div className="flex flex-1 flex-wrap items-center justify-end gap-2">
          <button
            onClick={() => void scanSite(site.id, Boolean(conn?.connected))}
            className="flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium hover:bg-white/5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${scanningSites[site.id] ? 'animate-spin' : ''}`} />
            {t.overview.rescan}
          </button>
          <button
            onClick={() => void handlePreview()}
            className="flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium hover:bg-white/5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <Eye className="h-3.5 w-3.5 text-cyan-400" />
            {t.sync.previewPlan}
          </button>
          <button
            onClick={() => void handleExecute()}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-500 to-cyan-500 px-4 text-xs font-semibold text-white shadow-md shadow-indigo-500/20 hover:opacity-95"
          >
            <Play className="h-3.5 w-3.5" />
            {selected.size > 0 ? `${t.sync.executeSelected} (${selected.size})` : t.sync.executeAll}
          </button>
        </div>
      </div>

      {/* Filter pills & selection toggles */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {filters.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                filter === f.key
                  ? 'bg-indigo-500 text-white shadow-sm'
                  : 'border border-transparent hover:bg-white/5'
              }`}
              style={filter === f.key ? undefined : { color: 'var(--text-secondary)' }}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 text-xs">
          <button
            onClick={() => setSelected(new Set(filteredItems.map((i) => i.relativePath)))}
            className="text-indigo-400 hover:underline"
          >
            {t.sync.selectAll}
          </button>
          <button onClick={() => setSelected(new Set())} style={{ color: 'var(--text-muted)' }} className="hover:underline">
            {t.sync.deselectAll}
          </button>
        </div>
      </div>

      {/* Checkboxes row */}
      <div className="flex flex-wrap items-center gap-4 px-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
        {scan?.git.isRepo && scan.git.headCommit && (
          <label className="flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={markDeployedAfter}
              onChange={(e) => setMarkDeployedAfter(e.target.checked)}
              className="accent-violet-500"
            />
            <span>{t.sync.markDeployedAfter}</span>
          </label>
        )}
        <label className="flex cursor-pointer items-center gap-1.5 text-amber-400/90">
          <input
            type="checkbox"
            checked={includeSensitive}
            onChange={(e) => setIncludeSensitive(e.target.checked)}
            className="accent-amber-500"
          />
          <span>{t.sync.includeSensitive}</span>
        </label>
      </div>

      {/* Grouped File & Folder Tree */}
      <div className="card-elevated flex-1 overflow-y-auto rounded-2xl p-2">
        {groupedByFolder.length === 0 ? (
          <div className="flex h-48 items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>
            {t.sync.noItems}
          </div>
        ) : (
          <div className="space-y-1.5">
            {groupedByFolder.map(([folder, items]) => {
              const collapsed = collapsedFolders.has(folder);
              const allChecked = items.every((i) => selected.has(i.relativePath));
              return (
                <div key={folder} className="overflow-hidden rounded-xl border" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div
                    className="flex items-center justify-between px-3 py-2"
                    style={{ background: 'var(--bg-surface-2)' }}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <button onClick={() => toggleFolderCollapse(folder)} style={{ color: 'var(--text-muted)' }}>
                        {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      </button>
                      <button onClick={() => toggleFolderSelect(items)} className="text-indigo-400">
                        {allChecked ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5 opacity-60" />}
                      </button>
                      <Folder className="h-3.5 w-3.5 text-indigo-400" />
                      <span className="font-mono-code truncate text-xs font-semibold">{folder}</span>
                    </div>
                    <span className="tabular-nums rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold">
                      {items.length}
                    </span>
                  </div>

                  {!collapsed && (
                    <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                      {items.map((item) => {
                        const checked = selected.has(item.relativePath);
                        const fileName = item.relativePath.split('/').pop() ?? item.relativePath;
                        return (
                          <div
                            key={item.relativePath}
                            className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs transition hover:bg-white/5 ${
                              checked ? 'bg-indigo-500/8' : ''
                            }`}
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
                              <button onClick={() => toggleItem(item.relativePath)} className="text-indigo-400 shrink-0">
                                {checked ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5 opacity-45" />}
                              </button>
                              <span className="font-mono-code truncate font-medium" title={item.relativePath}>
                                {fileName}
                              </span>
                              <span className={`shrink-0 rounded border px-1.5 py-px text-[10px] font-semibold ${STATUS_BADGE[item.status]}`}>
                                {t.sync.statusLabels[item.status]}
                              </span>
                              {item.sensitive && (
                                <span className="inline-flex shrink-0 items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-px text-[10px] font-semibold text-emerald-400">
                                  <ShieldAlert className="h-2.5 w-2.5" />
                                  {t.sync.protectedBadge}
                                </span>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              <span className="tabular-nums hidden sm:inline">
                                {formatBytes(item.localSize)}
                                {item.remoteSize !== undefined && ` / ${formatBytes(item.remoteSize)}`}
                              </span>
                              <span className="tabular-nums hidden md:inline">{formatTime(item.localMtime ?? item.remoteMtime)}</span>
                              <button
                                onClick={() => void openDiff(site.id, item.relativePath, conn?.connected ? 'remote' : 'git')}
                                className="flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium transition hover:border-indigo-400/50 hover:text-indigo-300"
                                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                              >
                                <FileDiff className="h-3 w-3" />
                                {t.sync.compare}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Dry Run Preview Modal */}
      {dryRunPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="card-elevated flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl animate-remo-in">
            <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center gap-2">
                <Eye className="h-4 w-4 text-cyan-400" />
                <h3 className="text-sm font-semibold">{t.sync.planPreviewTitle}</h3>
              </div>
              <button onClick={() => setDryRunPlan(null)} className="rounded-lg p-1 hover:bg-white/10">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-5 gap-2 border-b p-4 text-center text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="rounded-lg bg-indigo-500/10 py-2 text-indigo-300">
                <div className="tabular-nums text-lg font-bold">{dryRunPlan.stats.uploads}</div>
                <div className="text-[10px]">{t.sync.uploads}</div>
              </div>
              <div className="rounded-lg bg-sky-500/10 py-2 text-sky-300">
                <div className="tabular-nums text-lg font-bold">{dryRunPlan.stats.downloads}</div>
                <div className="text-[10px]">{t.sync.downloads}</div>
              </div>
              <div className="rounded-lg bg-rose-500/10 py-2 text-rose-300">
                <div className="tabular-nums text-lg font-bold">{dryRunPlan.stats.deletes}</div>
                <div className="text-[10px]">{t.sync.deletes}</div>
              </div>
              <div className="rounded-lg bg-amber-500/10 py-2 text-amber-300">
                <div className="tabular-nums text-lg font-bold">{dryRunPlan.stats.renames}</div>
                <div className="text-[10px]">{t.sync.renames}</div>
              </div>
              <div className="rounded-lg bg-slate-500/10 py-2 text-slate-300">
                <div className="tabular-nums text-lg font-bold">{dryRunPlan.stats.skips}</div>
                <div className="text-[10px]">{t.sync.skips}</div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1">
              {dryRunPlan.items.map((item) => (
                <div
                  key={`${item.action}:${item.relativePath}`}
                  className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs"
                  style={{ background: 'var(--bg-surface-2)' }}
                >
                  <span className="font-mono-code truncate">{item.relativePath}</span>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {item.reason}
                    </span>
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold uppercase">
                      {item.action}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 border-t px-5 py-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <button
                onClick={() => setDryRunPlan(null)}
                className="rounded-lg border px-4 py-1.5 text-xs font-medium hover:bg-white/5"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                {t.sync.cancel}
              </button>
              <button
                onClick={() => void handleExecute()}
                className="rounded-lg bg-indigo-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400"
              >
                {t.sync.confirmExecute}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
