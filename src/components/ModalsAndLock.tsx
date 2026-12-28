import { useState } from 'react';
import { AlertTriangle, Lock, ShieldAlert, X } from 'lucide-react';
import { getDict } from '../i18n';
import { useAppStore } from '../store/useAppStore';

export function TrustPromptModal() {
  const { prefs, trustPrompt, respondTrustPrompt } = useAppStore();
  if (!trustPrompt) return null;
  const t = getDict(prefs.language);
  const isMismatch = trustPrompt.reason === 'mismatch';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
      <div
        className={`card-elevated w-full max-w-lg rounded-2xl border p-6 animate-remo-in ${
          isMismatch ? 'border-rose-500/60' : 'border-amber-500/40'
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
              isMismatch ? 'bg-rose-500/20 text-rose-400' : 'bg-amber-500/20 text-amber-400'
            }`}
          >
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold">
              {isMismatch ? t.trustPrompt.mismatchTitle : t.trustPrompt.unknownTitle}
            </h2>
            <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {isMismatch ? t.trustPrompt.mismatchBody : t.trustPrompt.unknownBody}
            </p>
          </div>
        </div>

        <div className="mt-4 space-y-2 rounded-xl p-3 text-xs" style={{ background: 'var(--bg-surface-2)' }}>
          <div className="font-mono-code font-semibold">
            {trustPrompt.protocol.toUpperCase()} · {trustPrompt.host}:{trustPrompt.port}
          </div>
          <div>
            <span className="text-[10px] uppercase" style={{ color: 'var(--text-muted)' }}>
              {t.trustPrompt.fingerprint}
            </span>
            <div className="font-mono-code mt-0.5 break-all text-[11px] text-cyan-300 selectable">
              {trustPrompt.fingerprint}
            </div>
          </div>
          {trustPrompt.previousFingerprint && (
            <div>
              <span className="text-[10px] uppercase text-rose-400">
                {t.trustPrompt.previous}
              </span>
              <div className="font-mono-code mt-0.5 break-all text-[11px] text-rose-300 selectable">
                {trustPrompt.previousFingerprint}
              </div>
            </div>
          )}
          {(trustPrompt.subject || trustPrompt.issuer || trustPrompt.validTo) && (
            <div className="grid grid-cols-1 gap-1 border-t pt-2 text-[10px]" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}>
              {trustPrompt.subject && (
                <div>CN: <span className="font-mono-code" style={{ color: 'var(--text-secondary)' }}>{trustPrompt.subject}</span></div>
              )}
              {trustPrompt.issuer && (
                <div>Issuer: <span className="font-mono-code" style={{ color: 'var(--text-secondary)' }}>{trustPrompt.issuer}</span></div>
              )}
              {trustPrompt.validTo && (() => {
                const expMs = Date.parse(trustPrompt.validTo);
                const expired = Number.isFinite(expMs) && expMs < Date.now();
                return (
                  <div className={expired ? 'text-rose-400 font-semibold' : ''}>
                    Valid until: <span className="font-mono-code">{trustPrompt.validTo}</span>{expired ? ' (EXPIRED!)' : ''}
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={() => void respondTrustPrompt(false)}
            className="rounded-lg border px-4 py-2 text-xs font-medium hover:bg-white/10"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {t.trustPrompt.reject}
          </button>
          <button
            onClick={() => void respondTrustPrompt(true)}
            className={`rounded-lg px-4 py-2 text-xs font-semibold text-white ${
              isMismatch ? 'bg-rose-600 hover:bg-rose-500' : 'bg-emerald-600 hover:bg-emerald-500'
            }`}
          >
            {t.trustPrompt.trustAndPin}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ProdGuardModal() {
  const { prefs, prodGuard, closeProdGuard, setDock, pushToast } = useAppStore();
  if (!prodGuard.open || !prodGuard.req) return null;
  const t = getDict(prefs.language);

  const confirm = async () => {
    const req = prodGuard.req!;
    closeProdGuard();
    try {
      const res = await window.remoAPI.sync.execute({ ...req, confirmProd: true });
      setDock(true, 'queue');
      pushToast('success', `Queued ${res.queuedCount} production transfer(s).`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
      <div className="card-elevated w-full max-w-md rounded-2xl border border-rose-500/50 p-6 animate-remo-in">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/20 text-rose-400">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-rose-300">{t.prodGuard.title}</h2>
            <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {t.prodGuard.body}
            </p>
            {prodGuard.summary && (
              <div className="font-mono-code mt-3 rounded-lg bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
                {prodGuard.summary}
              </div>
            )}
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={closeProdGuard}
            className="rounded-lg border px-4 py-2 text-xs hover:bg-white/10"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {t.prodGuard.cancel}
          </button>
          <button
            onClick={() => void confirm()}
            className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500"
          >
            {t.prodGuard.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}

export function LockScreen() {
  const { prefs, unlockApp } = useAppStore();
  const t = getDict(prefs.language);
  const [pass, setPass] = useState('');
  const [err, setErr] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await unlockApp(pass);
    if (!ok) {
      setErr(true);
      setPass('');
    }
  };

  return (
    <div className="app-surface-bg flex h-screen w-screen items-center justify-center p-6">
      <form onSubmit={(e) => void submit(e)} className="card-elevated w-full max-w-sm rounded-2xl p-7 text-center animate-remo-in">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/20 text-indigo-400">
          <Lock className="h-6 w-6" />
        </div>
        <h1 className="text-base font-bold">{t.lockScreen.title}</h1>
        <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
          {t.lockScreen.subtitle}
        </p>
        <input
          autoFocus
          type="password"
          value={pass}
          onChange={(e) => {
            setPass(e.target.value);
            setErr(false);
          }}
          className="mt-4 h-10 w-full rounded-xl border px-3 text-center text-sm outline-none focus:border-indigo-400"
          style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)' }}
          placeholder="••••••••"
        />
        {err && <p className="mt-2 text-xs text-rose-400">{t.lockScreen.wrong}</p>}
        <button
          type="submit"
          className="mt-4 h-10 w-full rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 text-xs font-semibold text-white hover:opacity-95"
        >
          {t.lockScreen.unlock}
        </button>
      </form>
    </div>
  );
}

export function ToastStack() {
  const { toasts, dismissToast } = useAppStore();
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-12 end-4 z-[70] flex flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`flex max-w-sm items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs shadow-xl backdrop-blur-md animate-remo-in ${
            toast.level === 'error'
              ? 'border-rose-500/40 bg-rose-950/85 text-rose-200'
              : toast.level === 'warn'
                ? 'border-amber-500/40 bg-amber-950/85 text-amber-200'
                : toast.level === 'success'
                  ? 'border-emerald-500/40 bg-emerald-950/85 text-emerald-200'
                  : 'border-indigo-500/35 bg-slate-900/90 text-slate-100'
          }`}
        >
          <span className="truncate">{toast.message}</span>
          <button onClick={() => dismissToast(toast.id)} className="opacity-60 hover:opacity-100">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
