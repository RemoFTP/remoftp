import { useEffect, useMemo, useState } from 'react';
import {
  FileUp,
  FolderGit2,
  Languages,
  Moon,
  Plus,
  Search,
  Server,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { getDict } from '../i18n';
import { useAppStore } from '../store/useAppStore';

interface CommandItem {
  id: string;
  label: string;
  hint?: string;
  icon: typeof Search;
  run: () => void;
}

export function CommandPalette() {
  const {
    prefs,
    sites,
    commandPaletteOpen,
    setCommandPaletteOpen,
    setActiveSite,
    setActiveTab,
    openSiteModal,
    setSecurityModalOpen,
    setImportModalOpen,
    toggleLanguage,
    toggleTheme,
    setDock,
  } = useAppStore();
  const t = getDict(prefs.language);
  const [cursor, setCursor] = useState(0);
  const [query, setQuery] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      } else if (e.key === 'Escape' && commandPaletteOpen) {
        setCommandPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  useEffect(() => {
    if (commandPaletteOpen) { setQuery(''); setCursor(0); }
  }, [commandPaletteOpen]);

  const items = useMemo<CommandItem[]>(() => {
    const base: CommandItem[] = [
      { id: 'new-host', label: t.sidebar.addHost, icon: Plus, run: () => openSiteModal(null) },
      { id: 'import-fz', label: t.sidebar.importFz, icon: FileUp, run: () => setImportModalOpen(true) },
      { id: 'tab-sync', label: t.tabs.sync, icon: FolderGit2, run: () => setActiveTab('sync') },
      { id: 'security', label: t.titlebar.securityCenter, icon: ShieldCheck, run: () => setSecurityModalOpen(true) },
      { id: 'console', label: t.dock.console, icon: Terminal, run: () => setDock(true, 'console') },
      { id: 'theme', label: t.titlebar.toggleTheme, icon: Moon, run: () => void toggleTheme() },
      { id: 'lang', label: `${t.titlebar.toggleLang} / EN`, icon: Languages, run: () => void toggleLanguage() },
      ...sites.map((s) => ({
        id: `site:${s.id}`,
        label: s.name,
        hint: `${s.protocol.toUpperCase()} · ${s.host}`,
        icon: Server,
        run: () => {
          setActiveSite(s.id);
          setActiveTab('overview');
        },
      })),
    ];
    if (!sites.length) {
      for (const id of ['tab-sync', 'console']) {
        const index = base.findIndex(item => item.id === id);
        if (index !== -1) base.splice(index, 1);
      }
    }
    const q = query.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (i) => i.label.toLowerCase().includes(q) || (i.hint ?? '').toLowerCase().includes(q),
    );
  }, [query, sites, t]);

  if (!commandPaletteOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 pt-24 p-4 backdrop-blur-sm"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        className="card-elevated w-full max-w-lg overflow-hidden rounded-2xl animate-remo-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b px-4 py-3" style={{ borderColor: 'var(--border-subtle)' }}>
          <Search className="h-4 w-4 text-indigo-400" />
          <input
            autoFocus
            value={query}
            onChange={(e) => { setQuery(e.target.value); setCursor(0); }}
            onKeyDown={e => {
              if (!items.length) return;
              if (e.key === 'Enter') {
                setCommandPaletteOpen(false);
                items[cursor]?.run();
              }
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const next = (cursor + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
                setCursor(next);
                document.getElementById('command-' + next)?.scrollIntoView({ block: 'nearest' });
              }
            }}
            placeholder={t.commandPalette.placeholder}
            className="w-full bg-transparent text-sm outline-none"
          />
        </div>
        <div className="max-h-72 overflow-y-auto p-2 space-y-0.5">
          {items.length === 0 ? (
            <p className="py-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              {t.commandPalette.noResults}
            </p>
          ) : (
            items.map((item, index) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  id={'command-' + index}
                  style={cursor === index ? { background: 'var(--accent-soft)' } : undefined}
                  onClick={() => {
                    setCommandPaletteOpen(false);
                    item.run();
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-start text-xs transition hover:bg-indigo-500/15"
                >
                  <div className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 text-indigo-400" />
                    <span className="font-medium">{item.label}</span>
                  </div>
                  {item.hint && (
                    <span className="font-mono-code text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      {item.hint}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
