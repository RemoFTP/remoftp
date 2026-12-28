import { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Eye,
  FileDiff,
  Folder,
  FolderPlus,
  RefreshCw,
  Search,
  ShieldAlert,
  Square,
  X,
} from 'lucide-react';
import { getDict } from '../i18n';
import { useAppStore } from '../store/useAppStore';
import type { ConflictPolicy, SyncItem, SyncMode, SyncPlanResult } from '../types/api';
import { formatBytes } from '../utils/format';
import { getHumanItemMeta } from '../utils/humanStatus';

interface Props {
  initialFilter?: string;
  initialMode?: SyncMode;
}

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
    setActiveTab,
    setDock,
    pushToast,
    requestProdGuard,
  } = useAppStore();
  const t = getDict(prefs.language);
  const isFa = prefs.language === 'fa';

  const site = sites.find((s) => s.id === activeSiteId);
  const scan = activeSiteId ? scans[activeSiteId] : undefined;
  const conn = activeSiteId ? connections[activeSiteId] : undefined;

  const [filter, setFilter] = useState(initialFilter);
  const [searchQuery, setSearchQuery] = useState('');
  const [mode, setMode] = useState<SyncMode>(initialMode ?? 'push');
  const [policy, setPolicy] = useState<ConflictPolicy>(site?.defaultConflictPolicy ?? 'newer');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [includeSensitive, setIncludeSensitive] = useState(false);
  const [markDeployedAfter, setMarkDeployedAfter] = useState(mode === 'committed');
  const [dryRunPlan, setDryRunPlan] = useState<SyncPlanResult | null>(null);

  useEffect(() => {
    setDryRunPlan(null);
    setSelected(new Set());
    setIncludeSensitive(false);
  }, [scan]);

  const itemKey = (item: SyncItem) =>
    item.pairId ? `${item.pairId}:${item.relativePath}` : item.relativePath;

  const filterCounts = useMemo(() => {
    const items = scan?.items ?? [];
    const c = {
      all: items.length,
      committed: 0,
      modified: 0,
      new: 0,
      'remote-modified': 0,
      'remote-new': 0,
      remote: 0,
      conflict: 0,
      deleted: 0,
      sensitive: 0,
    };
    for (const i of items) {
      if (i.status === 'committed-unsynced') c.committed++;
      if (i.status === 'local-modified') c.modified++;
      if (i.status === 'local-new') c.new++;
      if (i.status === 'remote-modified') {
        c['remote-modified']++;
        c.remote++;
      }
      if (i.status === 'remote-new') {
        c['remote-new']++;
        c.remote++;
      }
      if (i.status === 'conflict') c.conflict++;
      if (i.status === 'local-deleted' || i.status === 'remote-deleted') c.deleted++;
      if (i.sensitive) c.sensitive++;
    }
    return c;
  }, [scan]);

  const filteredItems = useMemo(() => {
    const items = scan?.items ?? [];
    const q = searchQuery.trim().toLowerCase();
    return items.filter((i) => {
      if (q && !i.relativePath.toLowerCase().includes(q) && !(i.pairLabel ?? '').toLowerCase().includes(q)) {
        return false;
      }
      if (filter === 'all') return true;
      if (filter === 'committed') return i.status === 'committed-unsynced';
      if (filter === 'modified') return i.status === 'local-modified';
      if (filter === 'new') return i.status === 'local-new';
      if (filter === 'remote-modified') return i.status === 'remote-modified';
      if (filter === 'remote-new') return i.status === 'remote-new';
      if (filter === 'remote') return i.status === 'remote-new' || i.status === 'remote-modified';
      if (filter === 'conflict') return i.status === 'conflict';
      if (filter === 'deleted') return i.status === 'local-deleted' || i.status === 'remote-deleted';
      if (filter === 'sensitive') return Boolean(i.sensitive);
      return true;
    });
  }, [scan, filter, searchQuery]);

  const groupedByPairAndFolder = useMemo(() => {
    const map = new Map<string, SyncItem[]>();
    for (const item of filteredItems) {
      const groupName = item.pairLabel
        ? `${item.pairLabel}${item.folder !== '/' ? ` / ${item.folder}` : ''}`
        : item.folder;
      if (!map.has(groupName)) map.set(groupName, []);
      map.get(groupName)!.push(item);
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

  if (!site.folderPairs || site.folderPairs.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-8 animate-remo-in">
        <div className="card-elevated max-w-md rounded-2xl p-7 text-center">
          <FolderPlus className="mx-auto mb-3 h-10 w-10 text-cyan-400" />
          <h2 className="text-base font-bold">
            {isFa ? 'ابتدا پوشه‌های سینک را مشخص کن' : 'Pick folder pairs first'}
          </h2>
          <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {isFa
              ? 'برای جلوگیری از اسکن کل هاست، ابتدا در صفحه «نمای کلی» مشخص کن کدام پوشه‌های کامپیوتر با کدام پوشه‌های هاست همگام شوند.'
              : 'To avoid scanning the entire host, open Overview first and map the specific folders you want to sync.'}
          </p>
          <button
            onClick={() => setActiveTab('overview')}
            className="mt-5 rounded-xl bg-indigo-500 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-400"
          >
            {isFa ? 'رفتن به انتخاب پوشه‌ها' : 'Go to Folder Picker'}
          </button>
        </div>
      </div>
    );
  }

  const toggleItem = (key: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleGroupSelect = (items: SyncItem[]) => {
    setSelected((prev) => {
      const next = new Set(prev);
      const allSelected = items.every((i) => next.has(itemKey(i)));
      for (const i of items) {
        const k = itemKey(i);
        if (allSelected) next.delete(k);
        else next.add(k);
      }
      return next;
    });
  };

  const toggleGroupCollapse = (group: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });
  };

  const buildRequest = (dryRun: boolean) => ({
    siteId: site.id,
    scannedAt: scan?.scannedAt,
    confirmDeletes: Boolean(!dryRun && dryRunPlan?.stats.deletes),
    mode,
    policy,
    selectedPaths: selected.size > 0 ? Array.from(selected)
      : filter !== 'all' || searchQuery.trim() ? filteredItems.map(itemKey) : undefined,
    dryRun,
    includeSensitive,
    updateDeployedCommit: markDeployedAfter && Boolean(scan?.git.headCommit),
  });

  const handlePreview = async () => {
    if (!conn?.connected) {
      await connectSite(site.id);
      return;
    }
    if (!scan?.remoteConnected) {
      await scanSite(site.id, true);
      return;
    }
    try {
      const plan = await window.remoAPI.sync.plan(buildRequest(true));
      if (useAppStore.getState().scans[site.id] === scan) setDryRunPlan(plan);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  const handleExecute = async () => {
    if (!dryRunPlan || !conn?.connected || scanningSites[site.id]) return;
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
        isFa ? `${res.queuedCount} فایل به صف انتقال اضافه شد.` : `Queued ${res.queuedCount} transfer(s).`,
      );
      setSelected(new Set());
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  const modeHint = (m: SyncMode) => {
    if (!isFa) return '';
    switch (m) {
      case 'push':
        return 'فایل‌های تغییریافته کامپیوترت روی هاست آپلود می‌شوند.';
      case 'pull':
        return 'فایل‌های جدیدتر روی هاست به کامپیوترت دانلود می‌شوند.';
      case 'committed':
        return 'فقط فایل‌هایی که در گیت کامیت کرده‌ای و هنوز روی هاست نیستند آپلود می‌شوند.';
      case 'mirror':
        return 'هاست دقیقاً شبیه کامپیوترت می‌شود (فایل‌های اضافه روی هاست حذف می‌شوند).';
      case 'two-way':
        return 'هر طرفی که جدیدتر باشد جایگزین طرف دیگر می‌شود.';
    }
  };

  const filters: Array<{ key: keyof typeof filterCounts; label: string }> = [
    { key: 'all', label: t.sync.filters.all },
    { key: 'committed', label: t.sync.filters.committed },
    { key: 'modified', label: isFa ? 'جدیدتر در کامپیوتر' : 'Newer on PC' },
    { key: 'new', label: isFa ? 'فقط در کامپیوتر' : 'Only on PC' },
    { key: 'remote-modified', label: isFa ? 'جدیدتر در هاست' : 'Newer on Host' },
    { key: 'remote-new', label: isFa ? 'فقط در هاست' : 'Only on Host' },
    { key: 'conflict', label: t.sync.filters.conflict },
    { key: 'deleted', label: t.sync.filters.deleted },
    { key: 'sensitive', label: isFa ? 'محافظت‌شده' : 'Shielded' },
  ];

  return (
    <div className="flex h-full flex-col gap-3 p-4 animate-remo-in">
      {/* Controls bar */}
      <div className="card-elevated rounded-2xl p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-[10px] font-semibold" style={{ color: 'var(--text-muted)' }}>
              {isFa ? 'چه کاری انجام شود؟' : t.sync.modeLabel}
            </span>
            <select
              value={mode}
              onChange={(e) => {
                const m = e.target.value as SyncMode;
                setMode(m);
                if (m === 'committed') setMarkDeployedAfter(true);
              }}
              className="h-9 rounded-lg border px-2.5 text-xs font-medium outline-none"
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
            <span className="text-[10px] font-semibold" style={{ color: 'var(--text-muted)' }}>
              {isFa ? 'اگر فایل تکراری بود چه کنم؟' : t.sync.policyLabel}
            </span>
            <select
              value={policy}
              onChange={(e) => setPolicy(e.target.value as ConflictPolicy)}
              className="h-9 rounded-lg border px-2.5 text-xs font-medium outline-none"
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
              className="flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium hover:bg-white/5"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${scanningSites[site.id] ? 'animate-spin' : ''}`} />
              {t.overview.rescan}
            </button>
            <button
              disabled={scanningSites[site.id]}
              onClick={() => void handlePreview()}
              className="flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white"
            >
              <Eye className="h-4 w-4" />
              {!conn?.connected ? (isFa ? 'اتصال و بررسی' : 'Connect & scan') : t.sync.previewPlan}
              {selected.size > 0 && ` (${selected.size})`}
            </button>
          </div>
        </div>
        {modeHint(mode) && (
          <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
            {modeHint(mode)}
          </p>
        )}
      </div>

      {/* Filter pills, search & selection toggles */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {filters
            .filter((f) => f.key === 'all' || filterCounts[f.key] > 0 || filter === f.key)
            .map((f) => {
              const active = filter === f.key;
              return (
                <button
                  key={f.key}
                  onClick={() => setFilter(f.key)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                    active
                      ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm'
                      : 'border-[var(--border-subtle)] hover:bg-[var(--bg-hover)]'
                  }`}
                  style={active ? undefined : { color: 'var(--text-secondary)' }}
                >
                  <span>{f.label}</span>
                  <span
                    className={`tabular-nums rounded-full px-1.5 py-px text-[10px] font-bold ${
                      active ? 'bg-white/25 text-white' : 'bg-black/10 dark:bg-white/10'
                    }`}
                  >
                    {filterCounts[f.key]}
                  </span>
                </button>
              );
            })}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div
            className="flex h-7 items-center gap-1.5 rounded-lg border px-2"
            style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
          >
            <Search className="h-3 w-3 opacity-55" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isFa ? 'جستجو در فایل‌ها…' : 'Search files…'}
              className="w-36 bg-transparent text-xs outline-none sm:w-44"
              style={{ color: 'var(--text-primary)' }}
            />
            {searchQuery && (
              <button onClick={() => setSearchQuery('')} className="opacity-60 hover:opacity-100">
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <button
            onClick={() => setSelected(new Set(filteredItems.map(itemKey)))}
            className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
          >
            {t.sync.selectAll}
          </button>
          <button onClick={() => setSelected(new Set())} style={{ color: 'var(--text-muted)' }} className="hover:underline">
            {t.sync.deselectAll}
          </button>
        </div>
      </div>

      {/* Options row */}
      <div className="flex flex-wrap items-center gap-4 px-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
        {mode === 'committed' && !selected.size && filter === 'all' && !searchQuery.trim() && site.folderPairs.length === 1 && scan?.git.isRepo && scan.git.headCommit && (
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
        <label className="flex cursor-pointer items-center gap-1.5 text-amber-800 dark:text-amber-300">
          <input
            type="checkbox"
            checked={includeSensitive}
            onChange={(e) => setIncludeSensitive(e.target.checked)}
            className="accent-amber-500"
          />
          <span>{t.sync.includeSensitive}</span>
        </label>
      </div>

      {/* Grouped File & Folder Pair Tree */}
      <div className="card-elevated flex-1 overflow-y-auto rounded-2xl p-2">
        {groupedByPairAndFolder.length === 0 ? (
          <div className="flex h-48 items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>
            {t.sync.noItems}
          </div>
        ) : (
          <div className="space-y-2">
            {groupedByPairAndFolder.map(([group, items]) => {
              const collapsed = collapsedGroups.has(group);
              const allChecked = items.every((i) => selected.has(itemKey(i)));
              return (
                <div key={group} className="overflow-hidden rounded-xl border" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div
                    className="flex items-center justify-between px-3 py-2"
                    style={{ background: 'var(--bg-surface-2)' }}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <button onClick={() => toggleGroupCollapse(group)} style={{ color: 'var(--text-muted)' }}>
                        {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      </button>
                      <button onClick={() => toggleGroupSelect(items)} className="text-indigo-400">
                        {allChecked ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5 opacity-60" />}
                      </button>
                      <Folder className="h-3.5 w-3.5 text-indigo-400" />
                      <span className="truncate text-xs font-semibold">{group}</span>
                    </div>
                    <span className="tabular-nums rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold">
                      {items.length} {isFa ? 'فایل' : 'file(s)'}
                    </span>
                  </div>

                  {!collapsed && (
                    <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                      {items.map((item) => {
                        const key = itemKey(item);
                        const checked = selected.has(key);
                        const fileName = item.relativePath.split('/').pop() ?? item.relativePath;
                        const meta = getHumanItemMeta(item, prefs.language);
                        return (
                          <div
                            key={key}
                            className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs transition hover:bg-white/5 ${
                              checked ? 'bg-indigo-500/8' : ''
                            }`}
                          >
                            <div className="flex min-w-0 flex-1 items-start gap-2.5">
                              <button onClick={() => toggleItem(key)} className="mt-0.5 text-indigo-400 shrink-0">
                                {checked ? <CheckSquare className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5 opacity-45" />}
                              </button>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono-code truncate font-semibold" title={item.relativePath}>
                                    {fileName}
                                  </span>
                                  <span className={`shrink-0 rounded-full border px-2 py-px text-[10px] font-semibold ${meta.pillClass}`}>
                                    {meta.badge}
                                  </span>
                                  {item.sensitive && (
                                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-px text-[10px] font-semibold text-emerald-400">
                                      <ShieldAlert className="h-2.5 w-2.5" />
                                      {t.sync.protectedBadge}
                                    </span>
                                  )}
                                </div>
                                <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                                  {meta.sentence}
                                </p>
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              <span className="tabular-nums hidden sm:inline">
                                {formatBytes(item.localSize)}
                                {item.remoteSize !== undefined && ` ↔ ${formatBytes(item.remoteSize)}`}
                              </span>
                              <button
                                onClick={() =>
                                  void openDiff(
                                    site.id,
                                    item.relativePath,
                                    conn?.connected ? 'remote' : 'git',
                                    item.pairId,
                                  )
                                }
                                className="flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-medium transition hover:border-indigo-400/50 hover:text-indigo-300"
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

            <div className="grid grid-cols-6 gap-2 border-b p-4 text-center text-xs" style={{ borderColor: 'var(--border-subtle)' }}>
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
              <div className="rounded-lg bg-amber-500/10 py-2 text-amber-700 dark:text-amber-300">
                <div className="tabular-nums text-lg font-bold">{dryRunPlan.stats.conflicts}</div>
                <div>{isFa ? 'نیاز به تصمیم' : 'Unresolved'}</div>
              </div>
              <div className="rounded-lg bg-slate-500/10 py-2 text-slate-300">
                <div className="tabular-nums text-lg font-bold">{dryRunPlan.stats.skips}</div>
                <div className="text-[10px]">{t.sync.skips}</div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-1">
              {dryRunPlan.items.map((item) => (
                <div
                  key={`${item.pairId ?? ''}:${item.action}:${item.relativePath}`}
                  className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs"
                  style={{ background: 'var(--bg-surface-2)' }}
                >
                  <span className="font-mono-code truncate">
                    {item.pairLabel ? `[${item.pairLabel}] ` : ''}
                    {item.relativePath}
                    {item.targetName && <span className="block truncate text-[var(--accent)]" title={item.targetName}>{item.targetName}</span>}
                  </span>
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
                disabled={!conn?.connected || scanningSites[site.id] || !(dryRunPlan.stats.uploads + dryRunPlan.stats.downloads + dryRunPlan.stats.renames + dryRunPlan.stats.deletes)}
                onClick={() => void handleExecute()}
                className="rounded-lg bg-indigo-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400"
              >
                 {dryRunPlan.stats.deletes ? (isFa ? `تأیید انتقال و حذف ${dryRunPlan.stats.deletes} فایل` : `Transfer and delete ${dryRunPlan.stats.deletes} files`) : t.sync.confirmExecute}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
