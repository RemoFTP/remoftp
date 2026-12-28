export function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatSpeed(bps: number): string {
  if (!bps || bps <= 0) return '0 KB/s';
  return `${formatBytes(bps)}/s`;
}

export function formatTime(ts: number | string | undefined): string {
  if (!ts) return '—';
  const d = typeof ts === 'string' ? new Date(ts) : new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatRelativeShort(ts: number | string | undefined, isFa: boolean): string {
  if (!ts) return '—';
  const ms = typeof ts === 'string' ? new Date(ts).getTime() : ts;
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return isFa ? 'لحظاتی پیش' : 'just now';
  if (diffSec < 3600) return isFa ? `${Math.floor(diffSec / 60)} دقیقه پیش` : `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return isFa ? `${Math.floor(diffSec / 3600)} ساعت پیش` : `${Math.floor(diffSec / 3600)}h ago`;
  return isFa ? `${Math.floor(diffSec / 86400)} روز پیش` : `${Math.floor(diffSec / 86400)}d ago`;
}
