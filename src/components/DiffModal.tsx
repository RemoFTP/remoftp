import { FileDiff, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

export function DiffModal() {
  const { diffModal, closeDiff, prefs } = useAppStore();
  if (!diffModal.open) return null;

  const isFa = prefs.language === 'fa';
  const data = diffModal.data;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="card-elevated flex h-[84vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl animate-remo-in">
        <div className="flex items-center justify-between border-b px-5 py-3" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex min-w-0 items-center gap-2.5">
            <FileDiff className="h-4 w-4 text-cyan-400 shrink-0" />
            <span className="font-mono-code truncate text-xs font-semibold">
              {diffModal.relativePath}
            </span>
            {data && (
              <div className="flex items-center gap-1.5 text-[11px] font-mono-code">
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-400">+{data.stats.added}</span>
                <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-400">-{data.stats.removed}</span>
              </div>
            )}
          </div>
          <button onClick={closeDiff} className="rounded-lg p-1.5 hover:bg-white/10">
            <X className="h-4 w-4" />
          </button>
        </div>

        {diffModal.loading ? (
          <div className="flex flex-1 items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>
            {isFa ? 'در حال مقایسه فایل…' : 'Computing diff…'}
          </div>
        ) : diffModal.error ? (
          <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-rose-400">
            {diffModal.error}
          </div>
        ) : data?.isBinary ? (
          <div className="flex flex-1 items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>
            {isFa ? 'فایل باینری است و نمایش متنی ندارد.' : 'Binary file — text diff unavailable.'}
          </div>
        ) : data?.tooLarge ? (
          <div className="flex flex-1 items-center justify-center text-xs" style={{ color: 'var(--text-muted)' }}>
            {isFa ? 'فایل بزرگ‌تر از سقف پیش‌نمایش است.' : 'File exceeds preview diff limit.'}
          </div>
        ) : data ? (
          <>
            <div className="flex items-center justify-between border-b px-4 py-1.5 text-[11px]" style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface-2)', color: 'var(--text-muted)' }}>
              <span>{data.leftLabel}</span>
              <span>{data.rightLabel}</span>
            </div>
            <div className="font-mono-code flex-1 overflow-auto text-[12px] leading-5 selectable" dir="ltr">
              {data.lines.length === 0 ? (
                <div className="py-16 text-center text-xs text-emerald-400">
                  {isFa ? 'دو فایل کاملاً یکسان هستند.' : 'Files are identical.'}
                </div>
              ) : (
                data.lines.map((line, idx) => (
                  <div
                    key={idx}
                    className={`flex px-3 ${
                      line.type === 'add'
                        ? 'bg-emerald-500/15 text-emerald-200'
                        : line.type === 'remove'
                          ? 'bg-rose-500/15 text-rose-200'
                          : ''
                    }`}
                  >
                    <span className="w-10 shrink-0 select-none pe-2 text-right text-[10px] opacity-40">
                      {line.leftLine ?? ''}
                    </span>
                    <span className="w-10 shrink-0 select-none pe-2 text-right text-[10px] opacity-40">
                      {line.rightLine ?? ''}
                    </span>
                    <span className="w-4 shrink-0 select-none opacity-70">
                      {line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' '}
                    </span>
                    <pre className="m-0 whitespace-pre-wrap break-all">{line.content || ' '}</pre>
                  </div>
                ))
              )}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
