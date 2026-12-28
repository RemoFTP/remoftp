import { useState } from 'react';
import { FolderOpen, KeyRound, Loader2, ShieldCheck, Trash2, X } from 'lucide-react';
import { getDict } from '../i18n';
import { useAppStore } from '../store/useAppStore';
import type { AuthMethod, ConflictPolicy, EnvironmentTag, Protocol, SiteInput } from '../types/api';

const DEFAULT_PORT: Record<Protocol, number> = {
  ftp: 21,
  'ftps-explicit': 21,
  'ftps-implicit': 990,
  sftp: 22,
};

export function SiteModal() {
  const { prefs, siteModalOpen, editingSite, closeSiteModal, refreshSites, setActiveSite, scanSite, pushToast } = useAppStore();
  const t = getDict(prefs.language);

  const [form, setForm] = useState<SiteInput>(() =>
    editingSite
      ? {
          id: editingSite.id,
          name: editingSite.name,
          group: editingSite.group,
          protocol: editingSite.protocol,
          host: editingSite.host,
          port: editingSite.port,
          username: editingSite.username,
          authMethod: editingSite.authMethod,
          privateKeyPath: editingSite.privateKeyPath,
          localRoot: editingSite.localRoot,
          remoteRoot: editingSite.remoteRoot,
          folderPairs: editingSite.folderPairs ?? [],
          environment: editingSite.environment,
          defaultConflictPolicy: editingSite.defaultConflictPolicy,
          autoWatch: editingSite.autoWatch,
          respectGitignore: editingSite.respectGitignore,
          customIgnores: editingSite.customIgnores,
          protectSensitive: editingSite.protectSensitive,
          passiveMode: editingSite.passiveMode,
          strictTls: editingSite.strictTls,
          clockOffsetSeconds: editingSite.clockOffsetSeconds,
          autoDetectClockOffset: editingSite.autoDetectClockOffset,
          maxConnections: editingSite.maxConnections,
          encoding: editingSite.encoding,
          backupBeforeOverwrite: editingSite.backupBeforeOverwrite,
          password: '',
          passphrase: '',
        }
      : {
          name: '',
          group: 'Projects',
          protocol: 'sftp',
          host: '',
          port: 22,
          username: '',
          authMethod: 'password',
          localRoot: '',
          remoteRoot: '/public_html',
          folderPairs: [],
          environment: 'dev',
          defaultConflictPolicy: 'newer',
          autoWatch: true,
          respectGitignore: true,
          customIgnores: [],
          protectSensitive: true,
          passiveMode: true,
          strictTls: true,
          clockOffsetSeconds: 0,
          autoDetectClockOffset: true,
          maxConnections: 3,
          encoding: 'utf8',
          backupBeforeOverwrite: true,
          password: '',
          passphrase: '',
        },
  );
  const [ignoresText, setIgnoresText] = useState((form.customIgnores ?? []).join('\n'));
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  if (!siteModalOpen) return null;

  const setField = <K extends keyof SiteInput>(k: K, v: SiteInput[K]) => {
    setForm((prev) => ({ ...prev, [k]: v }));
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const payload = { ...form, customIgnores: ignoresText.split('\n').map((s) => s.trim()).filter(Boolean) };
      const res = await window.remoAPI.conn.test(payload);
      setTestResult({
        ok: res.ok,
        text: res.ok
          ? `OK (${res.latencyMs}ms)${res.tlsProtocol ? ` · ${res.tlsProtocol}` : ''}`
          : res.error ?? 'Failed',
      });
    } catch (err) {
      setTestResult({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload: SiteInput = {
        ...form,
        customIgnores: ignoresText.split('\n').map((s) => s.trim()).filter(Boolean),
      };
      if (!payload.password) delete payload.password;
      if (!payload.passphrase) delete payload.passphrase;
      if (editingSite && (editingSite.host !== payload.host || editingSite.port !== payload.port ||
          editingSite.protocol !== payload.protocol || editingSite.username !== payload.username) &&
          ((editingSite.hasPassword && !payload.password) || (editingSite.hasPassphrase && !payload.passphrase)) &&
          !confirm(prefs.language === 'fa' ? 'مقصد اتصال تغییر کرده. رمزهای قبلی حذف شوند؟' : 'Connection target changed. Remove previous credentials?')) return;
      const saved = await window.remoAPI.sites.save(payload);
      await refreshSites();
      setActiveSite(saved.id);
      if (editingSite) void scanSite(saved.id, false);
      pushToast('success', prefs.language === 'fa' ? `${saved.name} ذخیره شد.` : `${saved.name} saved.`);
      closeSiteModal();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingSite) return;
    if (!confirm(`${t.siteModal.deleteHost}: ${editingSite.name}?`)) return;
    try {
      await window.remoAPI.sites.delete(editingSite.id);
      await refreshSites();
      closeSiteModal();
    } catch (error) {
      pushToast('error', String(error));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div className="card-elevated flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl animate-remo-in">
        <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--border-subtle)' }}>
          <h2 className="text-sm font-semibold">
            {editingSite ? t.siteModal.editTitle : t.siteModal.addTitle}
          </h2>
          <button onClick={closeSiteModal} className="rounded-lg p-1 hover:bg-white/10">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Basic Row */}
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1">
              <span style={{ color: 'var(--text-secondary)' }}>{t.siteModal.name}</span>
              <input
                value={form.name}
                onChange={(e) => setField('name', e.target.value)}
                placeholder="My Website"
                className="h-9 rounded-lg border px-3 outline-none focus:border-indigo-400"
                style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)' }}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span style={{ color: 'var(--text-secondary)' }}>{t.siteModal.group}</span>
              <input
                value={form.group}
                onChange={(e) => setField('group', e.target.value)}
                className="h-9 rounded-lg border px-3 outline-none"
                style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)' }}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span style={{ color: 'var(--text-secondary)' }}>{t.siteModal.environment}</span>
              <select
                value={form.environment}
                onChange={(e) => setField('environment', e.target.value as EnvironmentTag)}
                className="h-9 rounded-lg border px-2.5 outline-none"
                style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)' }}
              >
                <option value="dev">{t.siteModal.envOptions.dev}</option>
                <option value="staging">{t.siteModal.envOptions.staging}</option>
                <option value="prod">{t.siteModal.envOptions.prod}</option>
              </select>
            </label>
          </div>

          {/* Connection Row */}
          <div className="grid gap-3 sm:grid-cols-4">
            <label className="flex flex-col gap-1">
              <span style={{ color: 'var(--text-secondary)' }}>{t.siteModal.protocol}</span>
              <select
                value={form.protocol}
                onChange={(e) => {
                  const p = e.target.value as Protocol;
                  setField('protocol', p);
                  setField('port', DEFAULT_PORT[p]);
                }}
                className="h-9 rounded-lg border px-2.5 outline-none"
                style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)' }}
              >
                <option value="sftp">SFTP (SSH)</option>
                <option value="ftps-explicit">FTPS (Explicit TLS)</option>
                <option value="ftps-implicit">FTPS (Implicit TLS)</option>
                <option value="ftp">FTP (Plain — not recommended)</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 sm:col-span-2">
              <span style={{ color: 'var(--text-secondary)' }}>{t.siteModal.host}</span>
              <input
                value={form.host}
                onChange={(e) => setField('host', e.target.value)}
                placeholder="ftp.example.com"
                className="font-mono-code h-9 rounded-lg border px-3 outline-none focus:border-indigo-400"
                style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)' }}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span style={{ color: 'var(--text-secondary)' }}>{t.siteModal.port}</span>
              <input
                type="number"
                value={form.port}
                onChange={(e) => setField('port', Number(e.target.value))}
                className="font-mono-code h-9 rounded-lg border px-3 outline-none"
                style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)' }}
              />
            </label>
          </div>

          {/* Auth Row */}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span style={{ color: 'var(--text-secondary)' }}>{t.siteModal.username}</span>
              <input
                value={form.username}
                onChange={(e) => setField('username', e.target.value)}
                className="font-mono-code h-9 rounded-lg border px-3 outline-none"
                style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)' }}
              />
            </label>
            {form.protocol === 'sftp' && (
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-secondary)' }}>{t.siteModal.authMethod}</span>
                <select
                  value={form.authMethod}
                  onChange={(e) => setField('authMethod', e.target.value as AuthMethod)}
                  className="h-9 rounded-lg border px-2.5 outline-none"
                  style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)' }}
                >
                  <option value="password">{t.siteModal.authOptions.password}</option>
                  <option value="ssh-key">{t.siteModal.authOptions['ssh-key']}</option>
                  <option value="ssh-agent">{t.siteModal.authOptions['ssh-agent']}</option>
                </select>
              </label>
            )}
          </div>

          {form.authMethod === 'password' && (
            <label className="flex flex-col gap-1">
              <span className="flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                {t.siteModal.password}
              </span>
              <input
                type="password"
                value={form.password ?? ''}
                onChange={(e) => setField('password', e.target.value)}
                placeholder={editingSite?.hasPassword ? t.siteModal.passwordSaved : '••••••••'}
                className="h-9 rounded-lg border px-3 outline-none focus:border-indigo-400"
                style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)' }}
              />
            </label>
          )}

          {form.protocol === 'sftp' && form.authMethod === 'ssh-key' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-secondary)' }}>{t.siteModal.privateKey}</span>
                <div className="flex gap-1.5">
                  <input
                    value={form.privateKeyPath ?? ''}
                    onChange={(e) => setField('privateKeyPath', e.target.value)}
                    className="font-mono-code h-9 flex-1 rounded-lg border px-3 outline-none"
                    style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)' }}
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const p = await window.remoAPI.dialogs.pickKeyFile();
                      if (p) setField('privateKeyPath', p);
                    }}
                    className="flex h-9 items-center gap-1 rounded-lg border px-2.5 hover:bg-white/5"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                  </button>
                </div>
              </label>
              <label className="flex flex-col gap-1">
                <span style={{ color: 'var(--text-secondary)' }}>{t.siteModal.passphrase}</span>
                <input
                  type="password"
                  value={form.passphrase ?? ''}
                  onChange={(e) => setField('passphrase', e.target.value)}
                  className="h-9 rounded-lg border px-3 outline-none"
                  style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)' }}
                />
              </label>
            </div>
          )}

          {/* Roots */}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span style={{ color: 'var(--text-secondary)' }}>{t.siteModal.localRoot}</span>
              <div className="flex gap-1.5">
                <input
                  value={form.localRoot}
                  onChange={(e) => setField('localRoot', e.target.value)}
                  placeholder="C:\Projects\my-app"
                  className="font-mono-code h-9 flex-1 rounded-lg border px-3 outline-none"
                  style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)' }}
                />
                <button
                  type="button"
                  onClick={async () => {
                    const p = await window.remoAPI.dialogs.pickFolder();
                    if (p) setField('localRoot', p);
                  }}
                  className="flex h-9 items-center gap-1 rounded-lg border px-2.5 hover:bg-white/5"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <FolderOpen className="h-3.5 w-3.5" />
                </button>
              </div>
            </label>
            <label className="flex flex-col gap-1">
              <span style={{ color: 'var(--text-secondary)' }}>{t.siteModal.remoteRoot}</span>
              <input
                value={form.remoteRoot}
                onChange={(e) => setField('remoteRoot', e.target.value)}
                placeholder="/public_html"
                className="font-mono-code h-9 rounded-lg border px-3 outline-none"
                style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)' }}
              />
            </label>
          </div>

          {/* Policy & Clock */}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span style={{ color: 'var(--text-secondary)' }}>{t.siteModal.defaultPolicy}</span>
              <select
                value={form.defaultConflictPolicy}
                onChange={(e) => setField('defaultConflictPolicy', e.target.value as ConflictPolicy)}
                className="h-9 rounded-lg border px-2.5 outline-none"
                style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)' }}
              >
                {(Object.keys(t.sync.policies) as ConflictPolicy[]).map((p) => (
                  <option key={p} value={p}>
                    {t.sync.policies[p]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span style={{ color: 'var(--text-secondary)' }}>{t.siteModal.clockOffset}</span>
              <input
                type="number"
                value={form.clockOffsetSeconds}
                onChange={(e) => setField('clockOffsetSeconds', Number(e.target.value))}
                className="font-mono-code h-9 rounded-lg border px-3 outline-none"
                style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)' }}
              />
            </label>
          </div>

          {/* Security & Sync Toggles */}
          <div className="grid gap-2 rounded-xl border p-3 sm:grid-cols-2" style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface-2)' }}>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={form.autoWatch} onChange={(e) => setField('autoWatch', e.target.checked)} className="accent-indigo-500" />
              <span>{t.siteModal.autoWatch}</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={form.respectGitignore} onChange={(e) => setField('respectGitignore', e.target.checked)} className="accent-indigo-500" />
              <span>{t.siteModal.respectGitignore}</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={form.protectSensitive} onChange={(e) => setField('protectSensitive', e.target.checked)} className="accent-emerald-500" />
              <span>{t.siteModal.protectSensitive}</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={form.backupBeforeOverwrite} onChange={(e) => setField('backupBeforeOverwrite', e.target.checked)} className="accent-amber-500" />
              <span>{t.siteModal.backupBeforeOverwrite}</span>
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span style={{ color: 'var(--text-secondary)' }}>{t.siteModal.customIgnores}</span>
            <textarea
              rows={2}
              value={ignoresText}
              onChange={(e) => setIgnoresText(e.target.value)}
              placeholder="*.log&#10;dist/&#10;cache/"
              className="font-mono-code rounded-lg border p-2.5 text-xs outline-none"
              style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)' }}
            />
          </label>

          {testResult && (
            <div
              className={`rounded-lg border px-3 py-2 text-xs ${
                testResult.ok
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
              }`}
            >
              {testResult.text}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center gap-2">
            {editingSite && (
              <button
                onClick={() => void handleDelete()}
                className="flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-400 hover:bg-rose-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t.siteModal.deleteHost}
              </button>
            )}
            <button
              onClick={() => void handleTest()}
              disabled={testing || !form.host}
              className="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium hover:bg-white/5 disabled:opacity-50"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {testing ? t.siteModal.testing : t.siteModal.testConn}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={closeSiteModal}
              className="rounded-lg border px-4 py-1.5 text-xs font-medium hover:bg-white/5"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              {t.siteModal.cancel}
            </button>
            <button
              onClick={() => void handleSave()}
              disabled={saving || !form.name || !form.host}
              className="rounded-lg bg-gradient-to-r from-indigo-500 to-cyan-500 px-4 py-1.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50"
            >
              {t.siteModal.save}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
