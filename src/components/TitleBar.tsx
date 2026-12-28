import { useEffect, useState } from 'react';
import {
  Languages,
  Minus,
  Moon,
  PanelLeft,
  Search,
  ShieldCheck,
  Square,
  Sun,
  X,
} from 'lucide-react';
import { getDict } from '../i18n';
import { useAppStore } from '../store/useAppStore';

export function TitleBar() {
  const {
    prefs,
    sites,
    activeSiteId,
    connections,
    toggleSidebar,
    toggleTheme,
    toggleLanguage,
    setSecurityModalOpen,
    setCommandPaletteOpen,
  } = useAppStore();
  const t = getDict(prefs.language);
  const [maximized, setMaximized] = useState(false);

  const activeSite = sites.find((s) => s.id === activeSiteId);
  const activeConn = activeSiteId ? connections[activeSiteId] : undefined;

  useEffect(() => {
    window.remoAPI.window.isMaximized().then(setMaximized).catch(() => {});
  }, []);

  const envColor =
    activeSite?.environment === 'prod'
      ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
      : activeSite?.environment === 'staging'
        ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
        : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';

  return (
    <header
      className="drag-region flex h-11 shrink-0 items-center justify-between border-b px-3 select-none"
      style={{
        borderColor: 'var(--border-subtle)',
        background: 'var(--bg-sidebar)',
        backdropFilter: 'blur(20px)',
      }}
    >
      {/* Brand + Sidebar toggle */}
      <div className="flex items-center gap-2.5">
        <button
          onClick={toggleSidebar}
          className="no-drag flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-secondary)' }}
          aria-label="Toggle sidebar"
        >
          <PanelLeft className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-2">
          <div
            className="flex h-6 w-6 items-center justify-center rounded-lg shadow-sm"
            style={{
              background: 'linear-gradient(135deg, #6366f1 0%, #22d3ee 100%)',
            }}
          >
            <ShieldCheck className="h-3.5 w-3.5 text-white" strokeWidth={2.4} />
          </div>
          <span className="text-sm font-semibold tracking-tight">{t.appName}</span>
        </div>

        {activeSite && (
          <div
            className="ms-2 flex items-center gap-2 rounded-full border px-2.5 py-0.5 text-xs"
            style={{
              borderColor: 'var(--border-subtle)',
              background: 'var(--bg-surface)',
            }}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                activeConn?.connected ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-slate-400'
              }`}
            />
            <span className="max-w-[140px] truncate font-medium">{activeSite.name}</span>
            <span className={`rounded border px-1.5 py-px text-[10px] font-semibold uppercase ${envColor}`}>
              {activeSite.environment}
            </span>
          </div>
        )}
      </div>

      {/* Center Command Palette Trigger */}
      <button
        onClick={() => setCommandPaletteOpen(true)}
        className="no-drag hidden h-7 w-72 items-center justify-between rounded-lg border px-2.5 text-xs transition-all hover:border-indigo-400/50 sm:flex"
        style={{
          borderColor: 'var(--border-subtle)',
          background: 'var(--bg-surface)',
          color: 'var(--text-muted)',
        }}
      >
        <span className="flex items-center gap-2">
          <Search className="h-3.5 w-3.5" />
          <span>{t.titlebar.searchPlaceholder}</span>
        </span>
        <kbd
          className="font-mono-code rounded border px-1.5 py-0.5 text-[10px]"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          Ctrl+K
        </kbd>
      </button>

      {/* Right actions + native window controls */}
      <div className="no-drag flex items-center gap-1">
        <button
          onClick={() => setSecurityModalOpen(true)}
          title={t.titlebar.securityCenter}
          className="flex h-7 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/12 dark:text-emerald-400"
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          <span className="hidden md:inline">{t.titlebar.securityCenter}</span>
        </button>

        <button
          onClick={() => void toggleLanguage()}
          title="Switch language"
          className="flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-secondary)' }}
        >
          <Languages className="h-3.5 w-3.5" />
          <span>{t.titlebar.toggleLang}</span>
        </button>

        <button
          onClick={() => void toggleTheme()}
          title={t.titlebar.toggleTheme}
          className="flex h-7 w-7 items-center justify-center rounded-lg transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-secondary)' }}
        >
          {prefs.theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </button>

        <div className="mx-1 h-4 w-px" style={{ background: 'var(--border-subtle)' }} />

        <button
          onClick={() => void window.remoAPI.window.minimize()}
          className="flex h-7 w-8 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-secondary)' }}
          aria-label="Minimize"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={async () => setMaximized(await window.remoAPI.window.maximize())}
          className="flex h-7 w-8 items-center justify-center rounded-md transition-colors hover:bg-[var(--bg-hover)]"
          style={{ color: 'var(--text-secondary)' }}
          aria-label={maximized ? 'Restore' : 'Maximize'}
        >
          <Square className="h-3 w-3" />
        </button>
        <button
          onClick={() => void window.remoAPI.window.close()}
          className="flex h-7 w-8 items-center justify-center rounded-md transition-colors hover:bg-rose-500 hover:text-white"
          style={{ color: 'var(--text-secondary)' }}
          aria-label="Close"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
