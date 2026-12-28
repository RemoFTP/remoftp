import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  History,
  Pause,
  Play,
  RotateCcw,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { getDict } from '../i18n';
import { useAppStore } from '../store/useAppStore';
import type { SnapshotRecord } from '../types/api';
import { formatBytes, formatSpeed, formatTime } from '../utils/format';
import { describeTransferStatus } from '../utils/humanStatus';

function SpeedSparkline({ values }: { values: number[] }) {
  const max = Math.max(1024, ...values);
  const w = 120;
  const h = 24;
  const points = values
    .map((v, i) => {
      const x = (i / Math.max(1, values.length - 1)) * w;
      const y = h - (v / max) * (h - 3) - 1;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={w} height={h} className="overflow-visible">
      <polyline fill="none" stroke="#22d3ee" strokeWidth="1.5" points={points} />
    </svg>
  );
}

export function ActivityDock() {
  const { prefs, dockOpen, dockTab, setDock, jobs, telemetry, consoleLogs, activeSiteId, pushToast } = useAppStore();
  const t = getDict(prefs.language);
  const [snapshots, setSnapshots] = useState<SnapshotRecord[]>([]);

  useEffect(() => {
    if (dockOpen && dockTab === 'snapshots') {
      window.remoAPI.snapshots.list(activeSiteId ?? undefined).then(setSnapshots).catch(() => {});
    }
  }, [dockOpen, dockTab, activeSiteId, jobs.length]);

  const activeJobs = jobs.filter((j) => j.status === 'queued' || j.status === 'running' || j.status === 'paused');
  const historyJobs = jobs.filter((j) => j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled');

  return (
    <footer
      className="shrink-0 border-t transition-all"
      style={{
        borderColor: 'var(--border-subtle)',
        background: 'var(--bg-sidebar)',
      }}
    >
      {/* Slim Header Bar */}
      <div className="flex h-10 items-center justify-between px-3 text-xs">
        <div className="flex items-center gap-1.5">
          {(
            [
              { id: 'queue', label: `${t.dock.queue} (${activeJobs.length})` },
              { id: 'history', label: `${t.dock.history} (${historyJobs.length})` },
              { id: 'snapshots', label: t.dock.snapshots },
              { id: 'console', label: t.dock.console, icon: Terminal },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setDock(!(dockOpen && dockTab === tab.id), tab.id)}
              className={`flex h-7 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
                dockOpen && dockTab === tab.id
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'hover:bg-[var(--bg-hover)]'
              }`}
              style={dockOpen && dockTab === tab.id ? undefined : { color: 'var(--text-secondary)' }}
            >
              {'icon' in tab && <Terminal className="h-3 w-3" />}
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          {telemetry.paused && <button className="text-amber-600 dark:text-amber-300" onClick={() => void window.remoAPI.queue.resume()}>{t.dock.resume}</button>}
          {telemetry.failedCount > 0 && <button className="text-rose-600 dark:text-rose-300" onClick={() => setDock(true, 'history')}>{telemetry.failedCount} {prefs.language === 'fa' ? 'ناموفق' : 'failed'}</button>}
          <div className="hidden items-center gap-2 xl:flex">
            <SpeedSparkline values={telemetry.speedHistory} />
            <span className="font-mono-code text-[10px] text-cyan-400">
              {formatSpeed(telemetry.activeSpeedBps)}
            </span>
          </div>
          <button
            onClick={() => setDock(!dockOpen)}
            className="flex h-6 w-6 items-center justify-center rounded hover:bg-white/10"
            style={{ color: 'var(--text-secondary)' }}
          >
            {dockOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Expandable Drawer Body */}
      {dockOpen && (
        <div className="h-44 overflow-hidden border-t flex flex-col" style={{ borderColor: 'var(--border-subtle)' }}>
          {dockTab === 'queue' && (
            <div className="flex h-full flex-col">
              <div className="flex items-center justify-end gap-2 border-b px-3 py-1 text-[10px]" style={{ borderColor: 'var(--border-subtle)' }}>
                <button hidden={telemetry.paused} onClick={() => void window.remoAPI.queue.pause()} className="flex items-center gap-1 hover:text-amber-300">
                  <Pause className="h-3 w-3" /> {t.dock.pause}
                </button>
                <button hidden={!telemetry.paused} onClick={() => void window.remoAPI.queue.resume()} className="flex items-center gap-1 hover:text-emerald-300">
                  <Play className="h-3 w-3" /> {t.dock.resume}
                </button>
                <button disabled={!telemetry.failedCount} onClick={() => void window.remoAPI.queue.retry()} className="flex items-center gap-1 hover:text-indigo-300">
                  <RotateCcw className="h-3 w-3" /> {t.dock.retry}
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {activeJobs.length === 0 ? (
                  <p className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                    {t.dock.noTransfers}
                  </p>
                ) : (
                  activeJobs.map((job) => {
                    const pct = job.totalBytes > 0 ? Math.min(100, Math.round((job.transferredBytes / job.totalBytes) * 100)) : 0;
                    return (
                      <div key={job.id} className="flex items-center gap-3 rounded-lg px-2.5 py-1.5 text-xs" style={{ background: 'var(--bg-surface-2)' }}>
                        <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-indigo-300">
                          {job.direction === 'upload'
                            ? prefs.language === 'fa' ? 'آپلود' : 'UP'
                            : job.direction === 'download'
                              ? prefs.language === 'fa' ? 'دانلود' : 'DOWN'
                              : job.direction}
                        </span>
                        {job.pairLabel && (
                          <span className="hidden rounded bg-white/10 px-1.5 py-0.5 text-[9px] sm:inline">
                            {job.pairLabel}
                          </span>
                        )}
                        <span className="font-mono-code flex-1 truncate">{job.relativePath}</span>
                        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-white/10">
                          <div className="h-full bg-gradient-to-r from-indigo-500 to-cyan-400" style={{ width: `${job.status === 'running' ? Math.max(8, pct) : pct}%` }} />
                        </div>
                        <span className="font-mono-code w-20 text-right text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          {job.status === 'running' ? formatSpeed(job.speedBps) : describeTransferStatus(job.status, prefs.language)}
                        </span>
                        <button hidden={job.status === "running"} title={t.sync.cancel} onClick={() => void window.remoAPI.queue.cancel(job.id)} className="opacity-60 hover:opacity-100">
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {dockTab === 'history' && (
            <div className="flex h-full flex-col">
              <div className="flex items-center justify-end border-b px-3 py-1 text-[10px]" style={{ borderColor: 'var(--border-subtle)' }}>
                <button onClick={() => void window.remoAPI.queue.clear()} className="flex items-center gap-1 hover:text-rose-300">
                  <Trash2 className="h-3 w-3" /> {t.dock.clear}
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-1">
                {historyJobs.length === 0 ? (
                  <p className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                    {t.dock.noTransfers}
                  </p>
                ) : (
                  historyJobs.map((job) => (
                    <div key={job.id} className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs" style={{ background: 'var(--bg-surface-2)' }}>
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                            job.status === 'completed'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {describeTransferStatus(job.status, prefs.language)}
                        </span>
                        {job.pairLabel && (
                          <span className="hidden rounded bg-white/10 px-1.5 py-0.5 text-[9px] sm:inline">
                            {job.pairLabel}
                          </span>
                        )}
                        <span className="font-mono-code truncate">{job.relativePath}</span>
                      </div>
                      <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {job.error ?? formatBytes(job.totalBytes)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {dockTab === 'snapshots' && (
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {snapshots.length === 0 ? (
                <p className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                  {t.dock.noSnapshots}
                </p>
              ) : (
                snapshots.map((snap) => (
                  <div key={snap.id} className="flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-xs" style={{ background: 'var(--bg-surface-2)' }}>
                    <div className="flex min-w-0 items-center gap-2">
                      <History className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                      <span className="font-mono-code truncate">{snap.relativePath}</span>
                      <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {formatBytes(snap.size)} · {formatTime(snap.createdAt)}
                      </span>
                    </div>
                    <button
                      onClick={async () => {
                        try {
                          await window.remoAPI.snapshots.restore(snap.id);
                          pushToast('success', `Restored ${snap.relativePath}`);
                        } catch (err) {
                          pushToast('error', err instanceof Error ? err.message : String(err));
                        }
                      }}
                      className="rounded-md bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/25"
                    >
                      {t.dock.restore}
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {dockTab === 'console' && (
            <div className="font-mono-code flex-1 overflow-y-auto p-2 text-[11px] leading-5 selectable" dir="ltr">
              {consoleLogs.length === 0 ? (
                <p className="py-8 text-center text-xs opacity-60">{t.dock.noLogs}</p>
              ) : (
                consoleLogs.map((log) => (
                  <div
                    key={log.id}
                    className={
                      log.direction === 'err'
                        ? 'text-rose-400'
                        : log.direction === 'cmd'
                          ? 'text-cyan-300'
                          : log.direction === 'res'
                            ? 'text-emerald-300'
                            : 'text-slate-400'
                    }
                  >
                    <span className="opacity-40 me-2">{log.timestamp.slice(11, 19)}</span>
                    <span>{log.text}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </footer>
  );
}
