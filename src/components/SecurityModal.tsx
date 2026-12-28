import { useEffect, useState } from 'react';
import { Download, Lock, ShieldCheck, Trash2, Unlock, X } from 'lucide-react';
import { getDict } from '../i18n';
import { useAppStore } from '../store/useAppStore';
import type { AuditEntry, TrustEntry } from '../types/api';
import { formatTime } from '../utils/format';

export function SecurityModal() {
  const { prefs, updatePrefs, securityModalOpen, setSecurityModalOpen, securityStatus, refreshSecurity, pushToast } = useAppStore();
  const t = getDict(prefs.language);
  const isFa = prefs.language === 'fa';
  const [trusted, setTrusted] = useState<TrustEntry[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [passInput, setPassInput] = useState('');

  const reload = async () => {
    const [tr, au] = await Promise.all([
      window.remoAPI.security.trustList(),
      window.remoAPI.security.auditList(),
    ]);
    setTrusted(tr);
    setAudit(au);
    await refreshSecurity();
  };

  useEffect(() => {
    if (securityModalOpen) {
      void reload();
    }
  }, [securityModalOpen]);

  if (!securityModalOpen) return null;

  const handleToggleLock = async () => {
    try {
      if (securityStatus?.masterLockEnabled) {
        const ok = await window.remoAPI.security.lockDisable(passInput);
        if (!ok) {
          pushToast('error', t.lockScreen.wrong);
          return;
        }
        pushToast('info', 'Master lock disabled');
      } else {
        await window.remoAPI.security.lockSet(passInput);
        pushToast('success', 'Master lock enabled');
      }
      setPassInput('');
      await reload();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div className="card-elevated flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl animate-remo-in">
        <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold">{t.security.title}</h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {t.security.subtitle}
              </p>
            </div>
          </div>
          <button onClick={() => setSecurityModalOpen(false)} className="rounded-lg p-1.5 hover:bg-white/10">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {/* Security Posture Grid */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3">
              <div className="text-[10px] text-emerald-300/80">{t.security.vault}</div>
              <div className="mt-1 font-semibold text-emerald-300">
                {securityStatus?.vaultAvailable ? t.security.active : 'Unavailable'}
              </div>
              <div className="mt-0.5 truncate text-[9px] text-emerald-200/60">
                {securityStatus?.vaultBackend}
              </div>
            </div>
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3">
              <div className="text-[10px] text-emerald-300/80">{t.security.sandbox}</div>
              <div className="mt-1 font-semibold text-emerald-300">{t.security.active}</div>
              <div className="mt-0.5 text-[9px] text-emerald-200/60">contextIsolation</div>
            </div>
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3">
              <div className="text-[10px] text-emerald-300/80">{t.security.csp}</div>
              <div className="mt-1 font-semibold text-emerald-300">{t.security.active}</div>
              <div className="mt-0.5 text-[9px] text-emerald-200/60">default-src &apos;self&apos;</div>
            </div>
            <div className="rounded-xl border border-cyan-500/25 bg-cyan-500/10 p-3">
              <div className="text-[10px] text-cyan-300/80">{t.security.telemetry}</div>
              <div className="mt-1 font-semibold text-cyan-300">{t.security.disabled}</div>
              <div className="mt-0.5 text-[9px] text-cyan-200/60">Open-Source MIT</div>
            </div>
          </div>

          {/* Master Passphrase Lock */}
          <div className="rounded-xl border p-4 space-y-3" style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface-2)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                {securityStatus?.masterLockEnabled ? (
                  <Lock className="h-4 w-4 text-emerald-400" />
                ) : (
                  <Unlock className="h-4 w-4 text-slate-400" />
                )}
                <span>{t.security.masterLock}</span>
              </div>
              {securityStatus?.masterLockEnabled && (
                <div className="flex items-center gap-2">
                  <label className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {isFa ? 'قفل خودکار:' : 'Auto-lock:'}
                  </label>
                  <select
                    value={prefs.autoLockMinutes}
                    onChange={(e) => void updatePrefs({ autoLockMinutes: Number(e.target.value) })}
                    className="h-7 rounded-lg border px-2 text-[11px] outline-none"
                    style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                  >
                    <option value={0}>{isFa ? 'خاموش' : 'Off'}</option>
                    <option value={1}>{isFa ? '۱ دقیقه' : '1 min'}</option>
                    <option value={5}>{isFa ? '۵ دقیقه' : '5 min'}</option>
                    <option value={15}>{isFa ? '۱۵ دقیقه' : '15 min'}</option>
                    <option value={30}>{isFa ? '۳۰ دقیقه' : '30 min'}</option>
                    <option value={60}>{isFa ? '۶۰ دقیقه' : '60 min'}</option>
                  </select>
                  <button
                    onClick={async () => {
                      await window.remoAPI.security.lockNow();
                      setSecurityModalOpen(false);
                      await refreshSecurity();
                    }}
                    className="h-7 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20"
                  >
                    {isFa ? 'قفل فوری' : 'Lock Now'}
                  </button>
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="password"
                value={passInput}
                onChange={(e) => setPassInput(e.target.value)}
                placeholder={
                  securityStatus?.masterLockEnabled
                    ? t.security.currentPassphrase
                    : t.security.passphrasePlaceholder
                }
                className="h-8 flex-1 min-w-[200px] rounded-lg border px-3 text-xs outline-none"
                style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              />
              <button
                onClick={() => void handleToggleLock()}
                className={`h-8 rounded-lg px-4 text-xs font-semibold text-white ${
                  securityStatus?.masterLockEnabled
                    ? 'bg-rose-500 hover:bg-rose-400'
                    : 'bg-emerald-600 hover:bg-emerald-500'
                }`}
              >
                {securityStatus?.masterLockEnabled ? t.security.disableLock : t.security.enableLock}
              </button>
            </div>
          </div>

          {/* Pinned Fingerprints */}
          <div>
            <h3 className="mb-2 font-semibold">{t.security.trustedHosts}</h3>
            {trusted.length === 0 ? (
              <p className="rounded-xl p-3 text-[11px]" style={{ background: 'var(--bg-surface-2)', color: 'var(--text-muted)' }}>
                {t.security.noTrusted}
              </p>
            ) : (
              <div className="space-y-1.5">
                {trusted.map((entry) => (
                  <div
                    key={entry.key}
                    className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2"
                    style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface-2)' }}
                  >
                    <div className="min-w-0">
                      <div className="font-mono-code font-semibold">
                        {entry.protocol.toUpperCase()} · {entry.host}:{entry.port}
                      </div>
                      <div className="font-mono-code truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        SHA-256: {entry.fingerprint}
                      </div>
                    </div>
                    <button
                      onClick={async () => {
                        await window.remoAPI.security.trustRevoke(entry.key);
                        await reload();
                      }}
                      className="flex shrink-0 items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[10px] font-semibold text-rose-400 hover:bg-rose-500/20"
                    >
                      <Trash2 className="h-3 w-3" />
                      {t.security.revoke}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Redacted Audit Log */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-semibold">{t.security.auditLog}</h3>
              <div className="flex items-center gap-3">
                <button
                  onClick={async () => {
                    try {
                      const saved = await window.remoAPI.security.auditExport();
                      if (saved) pushToast('success', isFa ? 'گزارش امنیتی ذخیره شد.' : 'Redacted audit log exported.');
                    } catch (err) {
                      pushToast('error', err instanceof Error ? err.message : String(err));
                    }
                  }}
                  className="flex items-center gap-1 text-[11px] text-cyan-400 hover:underline"
                >
                  <Download className="h-3 w-3" />
                  {isFa ? 'خروجی JSON' : 'Export JSON'}
                </button>
                <button
                  onClick={async () => {
                    await window.remoAPI.security.auditClear();
                    await reload();
                  }}
                  className="text-[11px] hover:underline"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t.security.clearLog}
                </button>
              </div>
            </div>
            <div className="max-h-48 overflow-y-auto rounded-xl border p-2 space-y-1" style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface-2)' }}>
              {audit.map((a) => (
                <div key={a.id} className="flex items-start justify-between gap-3 rounded px-2 py-1 text-[11px]">
                  <div className="min-w-0">
                    <span
                      className={`me-2 rounded px-1 py-px text-[9px] font-bold uppercase ${
                        a.level === 'security'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : a.level === 'error'
                            ? 'bg-rose-500/20 text-rose-300'
                            : a.level === 'warn'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-slate-500/20 text-slate-300'
                      }`}
                    >
                      {a.category}
                    </span>
                    <span style={{ color: 'var(--text-secondary)' }}>{a.message}</span>
                  </div>
                  <span className="font-mono-code shrink-0 text-[9px]" style={{ color: 'var(--text-muted)' }}>
                    {formatTime(a.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
