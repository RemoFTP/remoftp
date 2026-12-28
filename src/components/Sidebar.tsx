import {
  Search,
  FileUp,
  FolderGit2,
  Lock,
  Plus,
  Server,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';
import { getDict } from '../i18n';
import { useAppStore } from '../store/useAppStore';
import type { SiteConfig } from '../types/api';

function protoLabel(protocol: SiteConfig['protocol']): string {
  if (protocol === 'sftp') return 'SFTP';
  if (protocol === 'ftps-implicit' || protocol === 'ftps-explicit') return 'FTPS';
  return 'FTP';
}

export function Sidebar() {
  const {
    prefs,
    sidebarOpen,
    sites,
    activeSiteId,
    connections,
    scans,
    securityStatus,
    setActiveSite,
    openSiteModal,
    setImportModalOpen,
    setSecurityModalOpen,
    lockNow,
  } = useAppStore();
  const t = getDict(prefs.language);

  const [query, setQuery] = useState('');
  const isFa = prefs.language === 'fa';
  if (!sidebarOpen) return null;

  const matches = sites.filter(s => [s.name, s.host, s.group, s.protocol, s.environment]
    .some(value => value?.toLowerCase().includes(query.trim().toLowerCase())));
  const grouped = matches.reduce<Record<string, SiteConfig[]>>((acc, s) => {
    const key = s.group || (isFa ? 'عمومی' : 'General');
    if (!acc[key]) acc[key] = [];
    acc[key].push(s);
    return acc;
  }, Object.create(null));

  return (
    <aside
      className="glass-panel flex h-full w-64 shrink-0 flex-col border-e"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      {/* Header actions */}
      <div className="flex items-center justify-between px-3 pt-3 pb-2">
        <span
          className="text-[11px] font-semibold tracking-wider uppercase"
          style={{ color: 'var(--text-muted)' }}
        >
          {t.sidebar.hosts}
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setImportModalOpen(true)}
            title={t.sidebar.importFz}
            className="flex h-6 w-6 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <FileUp className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => openSiteModal(null)}
            title={t.sidebar.addHost}
            className="flex h-6 w-6 items-center justify-center rounded-md bg-indigo-500/15 text-indigo-600 transition-colors hover:bg-indigo-500/25 dark:text-indigo-400"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <label className="mx-3 my-2 flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs">
        <Search size={14} className="text-[var(--text-muted)]"/>
        <input type="search" className="min-w-0 flex-1 outline-none" dir="auto"
          value={query} onChange={e => setQuery(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape') setQuery('');
            if (e.key === 'Enter' && matches.length) setActiveSite(matches[0].id);
          }}
          placeholder={isFa ? 'جستجوی هاست یا گروه' : 'Search hosts or groups'}/>
      </label>
      {!matches.length && !!sites.length && <p className="p-4 text-center text-xs">{t.commandPalette.noResults}</p>}
      {/* Host list */}
      <div className="flex-1 overflow-y-auto px-2 pb-3">
        {sites.length === 0 ? (
          <div
            className="mt-6 rounded-xl border border-dashed p-4 text-center"
            style={{ borderColor: 'var(--border-strong)' }}
          >
            <Server className="mx-auto mb-2 h-6 w-6 text-indigo-400/70" />
            <p className="text-xs font-medium">{t.sidebar.noHosts}</p>
            <p className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              {t.sidebar.noHostsHint}
            </p>
            <div className="mt-3 flex flex-col gap-1.5">
              <button
                onClick={() => openSiteModal(null)}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-400"
              >
                <Plus className="h-3.5 w-3.5" />
                {t.sidebar.addHost}
              </button>
              <button
                onClick={() => setImportModalOpen(true)}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition hover:bg-white/5"
                style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              >
                <FileUp className="h-3.5 w-3.5" />
                {t.sidebar.importFz}
              </button>
            </div>
          </div>
        ) : (
          Object.entries(grouped).map(([groupName, groupSites]) => (
            <div key={groupName} className="mb-3">
              <div
                className="px-2 py-1 text-[10px] font-semibold tracking-wider uppercase"
                style={{ color: 'var(--text-muted)' }}
              >
                {groupName}
              </div>
              <div className="space-y-1">
                {groupSites.map((site) => {
                  const isActive = site.id === activeSiteId;
                  const conn = connections[site.id];
                  const scan = scans[site.id];
                  const changedCount = scan?.counts.totalChanged ?? 0;
                  const committedCount = scan?.counts.committedUnsynced ?? 0;

                  return (
                    <button
                      key={site.id}
                      onClick={() => setActiveSite(site.id)}
                      className={`group flex w-full flex-col rounded-xl border px-2.5 py-2 text-start transition-all ${
                        isActive
                          ? 'border-indigo-500/40 bg-indigo-500/12 shadow-sm'
                          : 'border-transparent hover:bg-[var(--bg-hover)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              conn?.connected
                                ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                                : site.environment === 'prod'
                                  ? 'bg-rose-400/70'
                                  : 'bg-slate-500/70'
                            }`}
                          />
                          <span className="truncate text-xs font-semibold">{site.name}</span>
                        </div>
                        {site.folderPairs?.length === 0 ? (
                          <span className="shrink-0 rounded-full bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-cyan-800 dark:text-cyan-300">
                            {prefs.language === 'fa' ? 'انتخاب پوشه' : 'Pick folders'}
                          </span>
                        ) : changedCount > 0 ? (
                          <span
                            className={`tabular-nums shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                              committedCount > 0
                                ? 'bg-violet-500/20 text-violet-800 dark:text-violet-300'
                                : 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {changedCount}
                          </span>
                        ) : scan?.remoteConnected && !scan.pairSummaries.some(p => p.enabled && (!p.scanned || p.error)) ? (
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400/60" title={t.sidebar.synced} />
                        ) : null}
                      </div>

                      <div className="mt-1 flex items-center justify-between gap-1 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        <span className="font-mono-code truncate max-w-[130px]">{site.host}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          {scan?.git.isRepo && (
                            <span className="inline-flex items-center gap-0.5 text-violet-400">
                              <FolderGit2 className="h-2.5 w-2.5" />
                            </span>
                          )}
                          <span
                            className="rounded px-1 py-px text-[9px] font-semibold uppercase"
                            style={{ background: 'var(--bg-surface-2)', color: 'var(--text-secondary)' }}
                          >
                            {protoLabel(site.protocol)}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Security & Open Source Motto Footer */}
      <div className="border-t p-2.5" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setSecurityModalOpen(true)}
            className="flex flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-start transition-colors hover:bg-emerald-500/10"
          >
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
            <div className="min-w-0">
              <div className="truncate text-[10px] font-semibold text-emerald-400">
                {t.sidebar.openSourceBadge}
              </div>
              <div className="truncate text-[9px]" style={{ color: 'var(--text-muted)' }}>
                {securityStatus?.vaultBackend ?? 'Zero-Plaintext Vault'}
              </div>
            </div>
          </button>
          {securityStatus?.masterLockEnabled && (
            <button
              onClick={() => void lockNow()}
              title={t.sidebar.lockApp}
              className="flex h-8 w-8 items-center justify-center rounded-lg border transition hover:bg-white/10"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              <Lock className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
