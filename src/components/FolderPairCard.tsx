import { useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  Cloud,
  Edit3,
  FileDiff,
  Laptop,
  ListChecks,
  RefreshCw,
  Search,
  ShieldAlert,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  FolderPair,
  Language,
  PairScanSummary,
  SyncItem,
  SyncMode,
} from '../types/api';
import { formatBytes, formatRelativeShort } from '../utils/format';
import { getHumanItemMeta } from '../utils/humanStatus';

export type PairFilterKey =
  | 'all'
  | 'local-modified'
  | 'remote-modified'
  | 'local-new'
  | 'remote-new'
  | 'committed'
  | 'conflict'
  | 'deleted'
  | 'sensitive';

type SortKey = 'status' | 'newest' | 'name' | 'size';

interface Props {
  pair: FolderPair;
  summary?: PairScanSummary;
  pairItems: SyncItem[];
  language: Language;
  isConnected: boolean;
  isScanning: boolean;
  isExpanded: boolean;
  selectedItems: Set<string>;
  onToggleExpand: (pairId: string) => void;
  onExpandWithFilter?: (pairId: string) => void;
  onToggleSelectItem: (key: string) => void;
  onUpdateSelection: (keys: string[], select: boolean) => void;
  onScanPair: (pairId: string) => void;
  onRunSync: (mode: SyncMode, pairIds?: string[], specificPaths?: string[]) => void;
  onTransferSingleFile: (item: SyncItem, direction: 'upload' | 'download') => void;
  onTransferBatch: (items: SyncItem[], direction: 'upload' | 'download') => void;
  onOpenDiff: (relativePath: string, pairId: string) => void;
  onJumpToSync: (filter?: string, mode?: SyncMode) => void;
  onToggleEnabled: (pair: FolderPair) => void;
  onEdit: (pair: FolderPair) => void;
  onDelete: (pair: FolderPair) => void;
}

const STATUS_RANK: Record<string, number> = {
  conflict: 0,
  'committed-unsynced': 1,
  'local-modified': 2,
  'remote-modified': 3,
  'local-new': 4,
  'remote-new': 5,
  'local-deleted': 6,
  'remote-deleted': 7,
};

function matchesFilter(item: SyncItem, filter: PairFilterKey): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'local-modified':
      return item.status === 'local-modified';
    case 'remote-modified':
      return item.status === 'remote-modified';
    case 'local-new':
      return item.status === 'local-new';
    case 'remote-new':
      return item.status === 'remote-new';
    case 'committed':
      return item.status === 'committed-unsynced';
    case 'conflict':
      return item.status === 'conflict';
    case 'deleted':
      return item.status === 'local-deleted' || item.status === 'remote-deleted';
    case 'sensitive':
      return Boolean(item.sensitive);
  }
}

export function FolderPairCard({
  pair,
  summary,
  pairItems,
  language,
  isConnected,
  isScanning,
  isExpanded,
  selectedItems,
  onToggleExpand,
  onExpandWithFilter,
  onToggleSelectItem,
  onUpdateSelection,
  onScanPair,
  onRunSync,
  onTransferSingleFile,
  onTransferBatch,
  onOpenDiff,
  onJumpToSync,
  onToggleEnabled,
  onEdit,
  onDelete,
}: Props) {
  const isFa = language === 'fa';
  const [activeFilter, setActiveFilter] = useState<PairFilterKey>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('status');

  const changed = summary?.totalChanged ?? pairItems.length;

  const filterCounts = useMemo(() => {
    const counts: Record<PairFilterKey, number> = {
      all: pairItems.length,
      'local-modified': 0,
      'remote-modified': 0,
      'local-new': 0,
      'remote-new': 0,
      committed: 0,
      conflict: 0,
      deleted: 0,
      sensitive: 0,
    };
    for (const item of pairItems) {
      if (item.status === 'local-modified') counts['local-modified']++;
      else if (item.status === 'remote-modified') counts['remote-modified']++;
      else if (item.status === 'local-new') counts['local-new']++;
      else if (item.status === 'remote-new') counts['remote-new']++;
      else if (item.status === 'committed-unsynced') counts.committed++;
      else if (item.status === 'conflict') counts.conflict++;
      else if (item.status === 'local-deleted' || item.status === 'remote-deleted') counts.deleted++;
      if (item.sensitive) counts.sensitive++;
    }
    return counts;
  }, [pairItems]);

  // Fall back to 'all' if the active filter has no items after a rescan/sync
  const effectiveFilter: PairFilterKey =
    activeFilter !== 'all' && filterCounts[activeFilter] === 0 ? 'all' : activeFilter;

  const filterDefs: Array<{
    key: PairFilterKey;
    label: string;
    activeClass: string;
    idleClass: string;
  }> = [
    {
      key: 'all',
      label: isFa ? 'همه' : 'All',
      activeClass: 'bg-indigo-600 text-white border-indigo-600 shadow-sm',
      idleClass: 'border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]',
    },
    {
      key: 'local-modified',
      label: isFa ? 'جدیدتر در کامپیوتر' : 'Newer on PC',
      activeClass: 'bg-amber-500 text-white border-amber-500 shadow-sm',
      idleClass: 'border-amber-500/30 bg-amber-500/10 text-amber-800 hover:bg-amber-500/20 dark:text-amber-300',
    },
    {
      key: 'remote-modified',
      label: isFa ? 'جدیدتر در هاست' : 'Newer on Host',
      activeClass: 'bg-sky-600 text-white border-sky-600 shadow-sm',
      idleClass: 'border-sky-500/30 bg-sky-500/10 text-sky-800 hover:bg-sky-500/20 dark:text-sky-300',
    },
    {
      key: 'local-new',
      label: isFa ? 'فقط در کامپیوتر' : 'Only on PC',
      activeClass: 'bg-emerald-600 text-white border-emerald-600 shadow-sm',
      idleClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300',
    },
    {
      key: 'remote-new',
      label: isFa ? 'فقط در هاست' : 'Only on Host',
      activeClass: 'bg-cyan-600 text-white border-cyan-600 shadow-sm',
      idleClass: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-800 hover:bg-cyan-500/20 dark:text-cyan-300',
    },
    {
      key: 'committed',
      label: isFa ? 'کامیت‌شده گیت' : 'Git Committed',
      activeClass: 'bg-violet-600 text-white border-violet-600 shadow-sm',
      idleClass: 'border-violet-500/30 bg-violet-500/10 text-violet-800 hover:bg-violet-500/20 dark:text-violet-300',
    },
    {
      key: 'conflict',
      label: isFa ? 'تداخل دوطرفه' : 'Conflicts',
      activeClass: 'bg-rose-600 text-white border-rose-600 shadow-sm',
      idleClass: 'border-rose-500/30 bg-rose-500/10 text-rose-800 hover:bg-rose-500/20 dark:text-rose-300',
    },
    {
      key: 'deleted',
      label: isFa ? 'حذف‌شده' : 'Deleted',
      activeClass: 'bg-slate-600 text-white border-slate-600 shadow-sm',
      idleClass: 'border-slate-500/30 bg-slate-500/10 text-slate-700 hover:bg-slate-500/20 dark:text-slate-300',
    },
    {
      key: 'sensitive',
      label: isFa ? 'محافظت‌شده' : 'Shielded',
      activeClass: 'bg-emerald-700 text-white border-emerald-700 shadow-sm',
      idleClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 hover:bg-emerald-500/20 dark:text-emerald-300',
    },
  ];

  const visibleFilterDefs = filterDefs.filter((f) => f.key === 'all' || filterCounts[f.key] > 0);

  const visibleItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = pairItems.filter((item) => {
      if (!matchesFilter(item, effectiveFilter)) return false;
      if (q && !item.relativePath.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.relativePath.localeCompare(b.relativePath);
      if (sortBy === 'size') {
        const sa = Math.max(a.localSize ?? 0, a.remoteSize ?? 0);
        const sb = Math.max(b.localSize ?? 0, b.remoteSize ?? 0);
        return sb - sa;
      }
      if (sortBy === 'newest') {
        const ta = Math.max(a.localMtime ?? 0, a.remoteMtime ?? 0);
        const tb = Math.max(b.localMtime ?? 0, b.remoteMtime ?? 0);
        return tb - ta;
      }
      const ra = STATUS_RANK[a.status] ?? 99;
      const rb = STATUS_RANK[b.status] ?? 99;
      if (ra !== rb) return ra - rb;
      return a.relativePath.localeCompare(b.relativePath);
    });
  }, [pairItems, effectiveFilter, searchQuery, sortBy]);

  const visibleKeys = visibleItems.map((i) => `${pair.id}:${i.relativePath}`);
  const allVisibleSelected =
    visibleKeys.length > 0 && visibleKeys.every((k) => selectedItems.has(k));
  const selectedInVisible = visibleItems.filter((i) =>
    selectedItems.has(`${pair.id}:${i.relativePath}`),
  );
  const selectedInPair = pairItems.filter((i) =>
    selectedItems.has(`${pair.id}:${i.relativePath}`),
  );
  const uploadableVisible = visibleItems.filter((i) => !i.sensitive);

  const jumpToFilter = (e: React.MouseEvent, filter: PairFilterKey) => {
    e.stopPropagation();
    setActiveFilter(filter);
    if (!isExpanded && onExpandWithFilter) {
      onExpandWithFilter(pair.id);
    }
  };

  const isRemoteFilter = effectiveFilter === 'remote-modified' || effectiveFilter === 'remote-new';
  const isLocalFilter =
    effectiveFilter === 'local-modified' ||
    effectiveFilter === 'local-new' ||
    effectiveFilter === 'committed';

  return (
    <div
      className={`card-elevated overflow-hidden rounded-2xl transition-all ${
        !pair.enabled ? 'opacity-60' : ''
      } ${isExpanded ? 'border-indigo-500/35' : ''}`}
    >
      {/* Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <button
          onClick={() => onToggleExpand(pair.id)}
          className="flex min-w-0 flex-1 items-start gap-3 text-start"
        >
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-700 dark:text-indigo-300">
            {isExpanded ? <ChevronDown className="h-5 w-5" /> : <ChevronRight className="h-5 w-5" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[15px] font-bold">{pair.label}</span>
              {summary?.error ? (
                <span className="rounded-full border border-rose-500/30 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                  {summary.error}
                </span>
              ) : !summary?.scanned ? (
                <span className="rounded-full bg-slate-500/15 px-2.5 py-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-300">
                  {isFa ? 'هنوز اسکن نشده' : 'Not scanned yet'}
                </span>
              ) : changed === 0 ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {isConnected ? (isFa ? 'همه‌چیز همگام است' : 'Everything is synced')
                    : (isFa ? 'تغییر محلی پیدا نشد' : 'No local changes')}
                </span>
              ) : (
                <span className="rounded-full border border-amber-500/35 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                  {isFa
                    ? `${changed} فایل تغییر کرده — کلیک برای فیلتر و بررسی`
                    : `${changed} file(s) changed — click to filter`}
                </span>
              )}
              {pair.lastSyncedAt && (
                <span
                  className="inline-flex items-center gap-1 text-[11px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <Clock className="h-3 w-3" />
                  {isFa ? 'آخرین سینک:' : 'Synced:'}{' '}
                  {formatRelativeShort(pair.lastSyncedAt, isFa)}
                </span>
              )}
            </div>

            {/* Clear visual mapping line */}
            <div
              className="mt-2 flex flex-wrap items-center gap-2 text-[11px]"
              style={{ color: 'var(--text-muted)' }}
            >
              <span
                className="inline-flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-1"
                style={{ background: 'var(--bg-surface-2)' }}
              >
                <Laptop className="h-3.5 w-3.5 shrink-0 text-indigo-500 dark:text-indigo-400" />
                <span className="font-mono-code max-w-[260px] truncate" title={pair.localPath}>
                  {pair.localPath}
                </span>
              </span>
              <ArrowLeftRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
              <span
                className="inline-flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-1"
                style={{ background: 'var(--bg-surface-2)' }}
              >
                <Cloud className="h-3.5 w-3.5 shrink-0 text-cyan-600 dark:text-cyan-400" />
                <span className="font-mono-code max-w-[220px] truncate" title={pair.remotePath}>
                  {pair.remotePath}
                </span>
              </span>
            </div>

            {/* Clickable breakdown pills that open & filter directly */}
            {summary?.scanned && changed > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                {filterCounts.committed > 0 && (
                  <span
                    onClick={(e) => jumpToFilter(e, 'committed')}
                    className="cursor-pointer rounded-md border border-violet-500/25 bg-violet-500/12 px-2 py-0.5 text-violet-800 transition hover:bg-violet-500/22 dark:text-violet-300"
                  >
                    {filterCounts.committed} {isFa ? 'کامیت شده' : 'committed'}
                  </span>
                )}
                {filterCounts['local-modified'] > 0 && (
                  <span
                    onClick={(e) => jumpToFilter(e, 'local-modified')}
                    className="cursor-pointer rounded-md border border-amber-500/25 bg-amber-500/12 px-2 py-0.5 text-amber-800 transition hover:bg-amber-500/22 dark:text-amber-300"
                  >
                    {filterCounts['local-modified']} {isFa ? 'جدیدتر در کامپیوتر' : 'newer on PC'}
                  </span>
                )}
                {filterCounts['local-new'] > 0 && (
                  <span
                    onClick={(e) => jumpToFilter(e, 'local-new')}
                    className="cursor-pointer rounded-md border border-emerald-500/25 bg-emerald-500/12 px-2 py-0.5 text-emerald-800 transition hover:bg-emerald-500/22 dark:text-emerald-300"
                  >
                    {filterCounts['local-new']} {isFa ? 'جدید در کامپیوتر' : 'new on PC'}
                  </span>
                )}
                {filterCounts['remote-modified'] > 0 && (
                  <span
                    onClick={(e) => jumpToFilter(e, 'remote-modified')}
                    className="cursor-pointer rounded-md border border-sky-500/25 bg-sky-500/12 px-2 py-0.5 text-sky-800 transition hover:bg-sky-500/22 dark:text-sky-300"
                  >
                    {filterCounts['remote-modified']} {isFa ? 'جدیدتر در هاست' : 'newer on host'}
                  </span>
                )}
                {filterCounts['remote-new'] > 0 && (
                  <span
                    onClick={(e) => jumpToFilter(e, 'remote-new')}
                    className="cursor-pointer rounded-md border border-cyan-500/25 bg-cyan-500/12 px-2 py-0.5 text-cyan-800 transition hover:bg-cyan-500/22 dark:text-cyan-300"
                  >
                    {filterCounts['remote-new']} {isFa ? 'فقط در هاست' : 'only on host'}
                  </span>
                )}
                {filterCounts.conflict > 0 && (
                  <span
                    onClick={(e) => jumpToFilter(e, 'conflict')}
                    className="cursor-pointer rounded-md border border-rose-500/25 bg-rose-500/12 px-2 py-0.5 text-rose-800 transition hover:bg-rose-500/22 dark:text-rose-300"
                  >
                    {filterCounts.conflict} {isFa ? 'تداخل دوطرفه' : 'conflicts'}
                  </span>
                )}
                {filterCounts.sensitive > 0 && (
                  <span
                    onClick={(e) => jumpToFilter(e, 'sensitive')}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-emerald-800 transition hover:bg-emerald-500/20 dark:text-emerald-400"
                  >
                    <ShieldAlert className="h-3 w-3" />
                    {filterCounts.sensitive} {isFa ? 'محافظت‌شده (.env/کلید)' : 'protected'}
                  </span>
                )}
              </div>
            )}
          </div>
        </button>

        {/* One-click per-folder actions */}
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <button
            onClick={() => onScanPair(pair.id)}
            disabled={isScanning}
            title={isFa ? 'اسکن فقط این پوشه' : 'Scan only this folder'}
            className="flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium transition hover:bg-[var(--bg-hover)]"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <RefreshCw className={`h-3 w-3 ${isScanning ? 'animate-spin' : ''}`} />
            {isFa ? 'اسکن' : 'Scan'}
          </button>
          {summary && summary.remoteChanged > 0 && (
            <button
              onClick={() => onRunSync('pull', [pair.id])}
              className="flex h-8 items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 text-[11px] font-semibold text-sky-800 transition hover:bg-sky-500/20 dark:text-sky-300"
            >
              <ArrowDownToLine className="h-3 w-3" />
              {isFa ? 'دریافت از هاست' : 'Pull'}
            </button>
          )}
          <button
            onClick={() => onRunSync('push', [pair.id])}
            disabled={!pair.enabled || isScanning || Boolean(summary?.scanned && changed === 0 && isConnected)}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-600 to-cyan-600 px-3 text-[11px] font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-40"
          >
            <ArrowUpFromLine className="h-3.5 w-3.5" />
            {isFa ? 'سینک فقط این پوشه' : 'Sync This Folder'}
          </button>
          <button
            onClick={() => onToggleEnabled(pair)}
            title={
              pair.enabled
                ? isFa
                  ? 'موقتاً غیرفعال کن'
                  : 'Disable pair'
                : isFa
                  ? 'فعال کن'
                  : 'Enable pair'
            }
            className="flex h-8 w-8 items-center justify-center rounded-lg border text-[10px] hover:bg-[var(--bg-hover)]"
            style={{
              borderColor: 'var(--border-subtle)',
              color: pair.enabled ? '#10b981' : 'var(--text-muted)',
            }}
          >
            {pair.enabled ? '●' : '○'}
          </button>
          <button
            onClick={() => onEdit(pair)}
            title={isFa ? 'ویرایش این جفت' : 'Edit pair'}
            className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Edit3 className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => onDelete(pair)}
            title={isFa ? 'حذف این جفت' : 'Delete pair'}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-rose-500/80 hover:bg-rose-500/15 hover:text-rose-600 dark:text-rose-400/80 dark:hover:text-rose-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Expanded Inline File List with Filters, Search & Sort */}
      {isExpanded && (
        <div
          className="border-t"
          style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface-2)' }}
        >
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
              {/* Filter Pills Bar */}
              <div
                className="flex flex-col gap-2.5 border-b px-4 py-3"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {visibleFilterDefs.map((f) => {
                    const isActive = effectiveFilter === f.key;
                    return (
                      <button
                        key={f.key}
                        onClick={() => setActiveFilter(f.key)}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                          isActive ? f.activeClass : f.idleClass
                        }`}
                      >
                        <span>{f.label}</span>
                        <span
                          className={`tabular-nums rounded-full px-1.5 py-px text-[10px] font-bold ${
                            isActive ? 'bg-white/25 text-white' : 'bg-black/10 dark:bg-white/10'
                          }`}
                        >
                          {filterCounts[f.key]}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Search + Sort + Contextual Batch Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      className="flex h-7 items-center gap-1.5 rounded-lg border px-2"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        background: 'var(--bg-surface)',
                      }}
                    >
                      <Search className="h-3 w-3 opacity-55" />
                      <input
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={isFa ? 'جستجوی فایل در این پوشه…' : 'Filter files…'}
                        className="w-40 bg-transparent text-[11px] outline-none sm:w-52"
                        style={{ color: 'var(--text-primary)' }}
                      />
                      {searchQuery && (
                        <button
                          onClick={() => setSearchQuery('')}
                          className="opacity-60 hover:opacity-100"
                          aria-label="Clear search"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>

                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as SortKey)}
                      className="h-7 rounded-lg border px-2 text-[11px] outline-none"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        background: 'var(--bg-surface)',
                        color: 'var(--text-primary)',
                      }}
                      aria-label={isFa ? 'مرتب‌سازی' : 'Sort files'}
                    >
                      <option value="status">{isFa ? 'مرتب‌سازی: وضعیت' : 'Sort: Status'}</option>
                      <option value="newest">{isFa ? 'مرتب‌سازی: جدیدترین' : 'Sort: Newest'}</option>
                      <option value="name">{isFa ? 'مرتب‌سازی: نام فایل' : 'Sort: Name'}</option>
                      <option value="size">{isFa ? 'مرتب‌سازی: حجم' : 'Sort: Size'}</option>
                    </select>

                    <button
                      onClick={() => onUpdateSelection(visibleKeys, !allVisibleSelected)}
                      className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      {allVisibleSelected
                        ? isFa
                          ? 'لغو انتخاب این لیست'
                          : 'Unselect shown'
                        : isFa
                          ? `انتخاب همین لیست (${visibleItems.length})`
                          : `Select shown (${visibleItems.length})`}
                    </button>

                    <button
                      onClick={() =>
                        onJumpToSync(
                          effectiveFilter === 'local-modified'
                            ? 'modified'
                            : effectiveFilter === 'local-new'
                              ? 'new'
                              : effectiveFilter,
                        )
                      }
                      className="hidden items-center gap-1 hover:underline sm:inline-flex"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <ListChecks className="h-3 w-3" />
                      {isFa ? 'نمای پیشرفته و Dry Run' : 'Advanced Dry Run'}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {isRemoteFilter && visibleItems.length > 0 && selectedInVisible.length === 0 && (
                      <button
                        onClick={() => onTransferBatch(visibleItems, 'download')}
                        className="flex h-7 items-center gap-1 rounded-lg bg-sky-600 px-2.5 text-[11px] font-semibold text-white shadow-sm hover:bg-sky-500"
                      >
                        <ArrowDownToLine className="h-3 w-3" />
                        {isFa
                          ? `دریافت همه این‌ها (${visibleItems.length})`
                          : `Pull All Shown (${visibleItems.length})`}
                      </button>
                    )}

                    {isLocalFilter && uploadableVisible.length > 0 && selectedInVisible.length === 0 && (
                      <button
                        onClick={() => onTransferBatch(uploadableVisible, 'upload')}
                        className="flex h-7 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 text-[11px] font-semibold text-white shadow-sm hover:bg-indigo-500"
                      >
                        <ArrowUpFromLine className="h-3 w-3" />
                        {isFa
                          ? `آپلود همه این‌ها (${uploadableVisible.length})`
                          : `Push All Shown (${uploadableVisible.length})`}
                      </button>
                    )}

                    {selectedInPair.length > 0 && (
                      <>
                        {selectedInPair.some(
                          (i) => i.status === 'remote-new' || i.status === 'remote-modified' || i.status === 'conflict',
                        ) && (
                          <button
                            onClick={() => onTransferBatch(selectedInPair, 'download')}
                            className="flex h-7 items-center gap-1 rounded-lg bg-sky-600 px-2.5 text-[11px] font-semibold text-white hover:bg-sky-500"
                          >
                            <ArrowDownToLine className="h-3 w-3" />
                            {isFa
                              ? `دریافت انتخابی (${selectedInPair.length})`
                              : `Pull Selected (${selectedInPair.length})`}
                          </button>
                        )}
                        <button
                          onClick={() =>
                            onRunSync(
                              'push',
                              [pair.id],
                              selectedInPair.map((i) => `${pair.id}:${i.relativePath}`),
                            )
                          }
                          className="flex h-7 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 text-[11px] font-semibold text-white hover:bg-indigo-500"
                        >
                          <ArrowUpFromLine className="h-3 w-3" />
                          {isFa
                            ? `آپلود انتخابی (${selectedInPair.length})`
                            : `Sync Selected (${selectedInPair.length})`}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* File Rows */}
              {visibleItems.length === 0 ? (
                <div className="px-5 py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                  {isFa
                    ? 'هیچ فایلی با فیلتر یا جستجوی فعلی مطابقت ندارد.'
                    : 'No files match the current filter or search.'}
                </div>
              ) : (
                <div
                  className="max-h-96 divide-y overflow-y-auto"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  {visibleItems.map((item) => {
                    const key = `${pair.id}:${item.relativePath}`;
                    const checked = selectedItems.has(key);
                    const meta = getHumanItemMeta(item, language);
                    const isRemoteSide =
                      item.status === 'remote-new' || item.status === 'remote-modified';
                    const isConflict = item.status === 'conflict';
                    const localNewer =
                      item.localMtime !== undefined &&
                      item.remoteMtime !== undefined &&
                      item.localMtime > item.remoteMtime;
                    const remoteNewer =
                      item.localMtime !== undefined &&
                      item.remoteMtime !== undefined &&
                      item.remoteMtime > item.localMtime;

                    return (
                      <div
                        key={key}
                        className={`flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs transition hover:bg-[var(--bg-hover)] ${
                          checked ? 'bg-indigo-500/10' : ''
                        }`}
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-2.5">
                          <button
                            onClick={() => onToggleSelectItem(key)}
                            className="mt-0.5 shrink-0 text-indigo-600 dark:text-indigo-400"
                          >
                            {checked ? (
                              <CheckSquare className="h-4 w-4" />
                            ) : (
                              <Square className="h-4 w-4 opacity-45" />
                            )}
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono-code truncate font-semibold">
                                {item.relativePath}
                              </span>
                              <span
                                className={`shrink-0 rounded-full border px-2 py-px text-[10px] font-semibold ${meta.pillClass}`}
                              >
                                {meta.badge}
                              </span>
                              {item.sensitive && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-px text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                  <ShieldAlert className="h-2.5 w-2.5" />
                                  {isFa ? 'محافظت‌شده' : 'Shielded'}
                                </span>
                              )}
                            </div>

                            {/* Side-by-side local vs host timestamp/size clarity */}
                            <div
                              className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {item.localMtime !== undefined && (
                                <span
                                  className={`inline-flex items-center gap-1 ${
                                    localNewer
                                      ? 'font-semibold text-amber-700 dark:text-amber-300'
                                      : ''
                                  }`}
                                >
                                  <Laptop className="h-3 w-3 opacity-75" />
                                  {isFa ? 'کامپیوتر:' : 'PC:'}{' '}
                                  {formatRelativeShort(item.localMtime, isFa)} ·{' '}
                                  <span className="font-mono-code">{formatBytes(item.localSize)}</span>
                                </span>
                              )}
                              {item.remoteMtime !== undefined && (
                                <span
                                  className={`inline-flex items-center gap-1 ${
                                    remoteNewer
                                      ? 'font-semibold text-sky-700 dark:text-sky-300'
                                      : ''
                                  }`}
                                >
                                  <Cloud className="h-3 w-3 opacity-75" />
                                  {isFa ? 'هاست:' : 'Host:'}{' '}
                                  {formatRelativeShort(item.remoteMtime, isFa)} ·{' '}
                                  <span className="font-mono-code">{formatBytes(item.remoteSize)}</span>
                                </span>
                              )}
                              {item.localMtime === undefined && item.remoteMtime === undefined && (
                                <span>{meta.sentence}</span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            onClick={() => onOpenDiff(item.relativePath, pair.id)}
                            className="flex h-7 items-center gap-1 rounded-lg border px-2 text-[10px] font-medium transition hover:border-cyan-500/50 hover:text-cyan-700 dark:hover:text-cyan-300"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            <FileDiff className="h-3 w-3" />
                            {isFa ? 'مقایسه' : 'Diff'}
                          </button>

                          {(isRemoteSide || isConflict) && (
                            <button
                              onClick={() => onTransferSingleFile(item, 'download')}
                              className="flex h-7 items-center gap-1 rounded-lg bg-sky-500/15 px-2.5 text-[10px] font-semibold text-sky-800 transition hover:bg-sky-500/25 dark:text-sky-300"
                            >
                              <ArrowDownToLine className="h-3 w-3" />
                              {isFa ? 'دریافت' : 'Pull'}
                            </button>
                          )}

                          {(!isRemoteSide || isConflict) && (
                            <button
                              disabled={item.sensitive}
                              onClick={() => onTransferSingleFile(item, 'upload')}
                              className="flex h-7 items-center gap-1 rounded-lg bg-indigo-500/18 px-2.5 text-[10px] font-semibold text-indigo-800 transition hover:bg-indigo-500/28 disabled:opacity-35 dark:text-indigo-300"
                            >
                              <ArrowUpFromLine className="h-3 w-3" />
                              {isFa ? 'آپلود' : 'Push'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {!isConnected && (
                <div
                  className="border-t px-4 py-1.5 text-[10px]"
                  style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
                >
                  {isFa
                    ? 'نکته: در حالت آفلاین فقط تغییرات کامپیوتر و گیت نمایش داده می‌شوند — برای دیدن فایل‌های جدیدتر روی هاست متصل شو.'
                    : 'Tip: Connect to compare timestamps against the live host.'}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
