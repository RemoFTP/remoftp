import { useEffect, useState } from 'react';
import { ArrowLeftRight, Check, Cloud, Folder, FolderOpen, Laptop, Loader2, X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import type { FolderPair, RemoteEntry, SiteConfig } from '../types/api';

interface Props {
  site: SiteConfig;
  initialPair?: FolderPair | null;
  onClose: () => void;
  onSave: (pair: FolderPair) => Promise<boolean>;
}

export function FolderPairModal({ site, initialPair, onClose, onSave }: Props) {
  const { prefs, connections, connectSite, pushToast } = useAppStore();
  const isFa = prefs.language === 'fa';
  const conn = connections[site.id];

  const [label, setLabel] = useState(initialPair?.label ?? '');
  const [localPath, setLocalPath] = useState(initialPair?.localPath ?? site.localRoot ?? '');
  const [remotePath, setRemotePath] = useState(initialPair?.remotePath ?? site.remoteRoot ?? '/');
  const [saving, setSaving] = useState(false);

  // Interactive remote folder browser so users never have to guess paths!
  const [browsingRemote, setBrowsingRemote] = useState(false);
  const [browseDir, setBrowseDir] = useState(initialPair?.remotePath ?? site.remoteRoot ?? '/');
  const [remoteDirs, setRemoteDirs] = useState<RemoteEntry[]>([]);
  const [loadingDirs, setLoadingDirs] = useState(false);

  const loadRemoteDirs = async (dir: string) => {
    setLoadingDirs(true);
    try {
      if (!conn?.connected) await connectSite(site.id);
      const list = await window.remoAPI.remote.list(site.id, dir);
      setRemoteDirs(list.filter((e) => e.type === 'dir'));
      setBrowseDir(dir);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingDirs(false);
    }
  };

  useEffect(() => {
    if (browsingRemote) {
      void loadRemoteDirs(browseDir);
    }
  }, [browsingRemote]);

  const handleSubmit = async () => {
    if (!localPath.trim() || !remotePath.trim()) {
      pushToast(
        'warn',
        isFa
          ? 'لطفاً هم پوشه کامپیوتر و هم پوشه هاست را انتخاب کن.'
          : 'Please pick both a local folder and a remote folder.',
      );
      return;
    }
    setSaving(true);
    try {
      const folderName =
        localPath.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ||
        remotePath.replace(/\/+$/, '').split('/').pop() ||
        'Folder';
      const pair: FolderPair = {
        id: initialPair?.id ?? `pair_${Date.now().toString(36)}`,
        label: label.trim() || folderName,
        localPath: localPath.trim(),
        remotePath: remotePath.trim().startsWith('/') ? remotePath.trim() : '/' + remotePath.trim(),
        enabled: initialPair?.enabled ?? true,
        lastSyncedAt: initialPair?.lastSyncedAt,
      };
      if (await onSave(pair)) onClose();
    } finally {
      setSaving(false);
    }
  };

  const goUpBrowse = () => {
    if (browseDir === '/') return;
    const parts = browseDir.split('/').filter(Boolean);
    parts.pop();
    void loadRemoteDirs(parts.length ? '/' + parts.join('/') : '/');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="card-elevated flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl animate-remo-in">
        <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
              <ArrowLeftRight className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold">
                {initialPair
                  ? isFa ? 'ویرایش جفت پوشه' : 'Edit Folder Pair'
                  : isFa ? 'انتخاب پوشه برای سینک' : 'Add Folder Pair to Sync'}
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {isFa
                  ? 'فقط همین دو پوشه با هم مقایسه و اسکن می‌شوند (نه کل هاست!)'
                  : 'Only these two folders will be scanned and compared — never the whole host.'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 hover:bg-white/10">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Friendly label */}
          <label className="flex flex-col gap-1.5">
            <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
              {isFa ? 'یک اسم ساده برای این پوشه (اختیاری)' : 'Short friendly name (optional)'}
            </span>
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder={isFa ? 'مثلاً: قالب اصلی سایت، بخش API، صفحه فرود' : 'e.g. Main Theme, API Backend, Assets'}
              className="h-10 rounded-xl border px-3.5 text-xs outline-none focus:border-indigo-400"
              style={{ background: 'var(--bg-surface-2)', borderColor: 'var(--border-subtle)' }}
            />
          </label>

          {/* Local Folder */}
          <div className="rounded-2xl border p-4 space-y-2" style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface-2)' }}>
            <div className="flex items-center gap-2 font-semibold text-indigo-300">
              <Laptop className="h-4 w-4" />
              <span>{isFa ? '۱. پوشه روی کامپیوتر شما' : '1. Folder on your computer'}</span>
            </div>
            <div className="flex gap-2">
              <input
                value={localPath}
                onChange={(e) => setLocalPath(e.target.value)}
                placeholder="C:\Projects\my-site\theme"
                className="font-mono-code h-9 flex-1 rounded-lg border px-3 text-xs outline-none focus:border-indigo-400"
                style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              />
              <button
                type="button"
                onClick={async () => {
                  const picked = await window.remoAPI.dialogs.pickFolder();
                  if (picked) {
                    setLocalPath(picked);
                    if (!label) {
                      const base = picked.replace(/[\\/]+$/, '').split(/[\\/]/).pop();
                      if (base) setLabel(base);
                    }
                  }
                }}
                className="flex h-9 items-center gap-1.5 rounded-lg bg-indigo-500/20 px-3 font-semibold text-indigo-300 hover:bg-indigo-500/30"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                {isFa ? 'انتخاب' : 'Browse'}
              </button>
            </div>
          </div>

          {/* Remote Folder */}
          <div className="rounded-2xl border p-4 space-y-2.5" style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface-2)' }}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-cyan-300">
                <Cloud className="h-4 w-4" />
                <span>{isFa ? '۲. پوشه همتای آن روی هاست' : '2. Matching folder on your host'}</span>
              </div>
              <button
                type="button"
                onClick={() => setBrowsingRemote((v) => !v)}
                className="rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/20"
              >
                {browsingRemote
                  ? isFa ? 'بستن مرورگر هاست' : 'Hide browser'
                  : isFa ? 'مرور پوشه‌های هاست' : 'Browse host folders'}
              </button>
            </div>

            <input
              value={remotePath}
              onChange={(e) => setRemotePath(e.target.value)}
              placeholder="/public_html/wp-content/themes/mytheme"
              className="font-mono-code h-9 w-full rounded-lg border px-3 text-xs outline-none focus:border-cyan-400"
              style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            />

            {browsingRemote && (
              <div className="overflow-hidden rounded-xl border" style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}>
                <div className="flex items-center justify-between border-b px-3 py-2 text-[11px]" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="flex min-w-0 items-center gap-2">
                    <button onClick={goUpBrowse} className="font-mono-code rounded px-1.5 py-0.5 hover:bg-white/10">
                      ..
                    </button>
                    <span className="font-mono-code truncate text-cyan-300">{browseDir}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setRemotePath(browseDir);
                      setBrowsingRemote(false);
                    }}
                    className="flex shrink-0 items-center gap-1 rounded-md bg-cyan-500 px-2.5 py-1 text-[10px] font-bold text-slate-950 hover:bg-cyan-400"
                  >
                    <Check className="h-3 w-3" />
                    {isFa ? 'انتخاب همین پوشه' : 'Use this folder'}
                  </button>
                </div>

                <div className="max-h-44 overflow-y-auto divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                  {loadingDirs ? (
                    <div className="flex items-center justify-center gap-2 py-6 text-xs" style={{ color: 'var(--text-muted)' }}>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      {isFa ? 'در حال خواندن پوشه‌های هاست…' : 'Loading remote folders…'}
                    </div>
                  ) : remoteDirs.length === 0 ? (
                    <div className="py-6 text-center text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {isFa ? 'زیرپوشه‌ای اینجا نیست.' : 'No subfolders here.'}
                    </div>
                  ) : (
                    remoteDirs.map((d) => (
                      <button
                        key={d.path}
                        type="button"
                        onClick={() => void loadRemoteDirs(d.path)}
                        className="flex w-full items-center gap-2 px-3 py-2 text-start text-xs hover:bg-white/5"
                      >
                        <Folder className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                        <span className="font-mono-code truncate">{d.name}</span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t px-5 py-3.5" style={{ borderColor: 'var(--border-subtle)' }}>
          <button
            onClick={onClose}
            className="rounded-xl border px-4 py-2 text-xs font-medium hover:bg-white/5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {isFa ? 'انصراف' : 'Cancel'}
          </button>
          <button
            onClick={() => void handleSubmit()}
            disabled={saving}
            className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 px-5 py-2 text-xs font-semibold text-white shadow-md hover:opacity-95 disabled:opacity-50"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {isFa ? 'ذخیره جفت پوشه' : 'Save Folder Pair'}
          </button>
        </div>
      </div>
    </div>
  );
}
