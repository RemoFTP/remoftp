import { useEffect, useState } from 'react';
import { FolderGit2, FolderSync, LayoutDashboard } from 'lucide-react';
import { ActivityDock } from './components/ActivityDock';
import { CommandPalette } from './components/CommandPalette';
import { DiffModal } from './components/DiffModal';
import { DualExplorer } from './components/DualExplorer';
import { HostOverview } from './components/HostOverview';
import { ImportFileZillaModal } from './components/ImportFileZillaModal';
import { LockScreen, ProdGuardModal, ToastStack, TrustPromptModal } from './components/ModalsAndLock';
import { SecurityModal } from './components/SecurityModal';
import { Sidebar } from './components/Sidebar';
import { SiteModal } from './components/SiteModal';
import { SyncCenter } from './components/SyncCenter';
import { TitleBar } from './components/TitleBar';
import { getDict } from './i18n';
import { useAppStore } from './store/useAppStore';
import type { SyncMode } from './types/api';

export function App() {
  const {
    initialized,
    prefs,
    securityStatus,
    activeSiteId,
    activeTab,
    scans,
    siteModalOpen,
    editingSite,
    setActiveTab,
    init,
  } = useAppStore();

  const [syncJump, setSyncJump] = useState<{ filter?: string; mode?: SyncMode; nonce: number }>({ nonce: 0 });

  useEffect(() => {
    void init();
  }, [init]);

  if (!initialized) {
    return <div className="app-surface-bg h-screen w-screen" />;
  }

  if (securityStatus?.isLocked) {
    return (
      <>
        <LockScreen />
        <ToastStack />
      </>
    );
  }

  const t = getDict(prefs.language);
  const changedCount = activeSiteId ? scans[activeSiteId]?.counts.totalChanged ?? 0 : 0;

  return (
    <div className="app-surface-bg flex h-screen w-screen flex-col overflow-hidden">
      <TitleBar />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar />

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* Sleek top view tabs */}
          {activeSiteId && (
            <nav
              className="flex shrink-0 items-center justify-between border-b px-4 py-1.5"
              style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-sidebar)' }}
            >
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setActiveTab('overview')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    activeTab === 'overview'
                      ? 'bg-indigo-500/18 text-indigo-300'
                      : 'hover:bg-white/5'
                  }`}
                  style={activeTab === 'overview' ? undefined : { color: 'var(--text-secondary)' }}
                >
                  <LayoutDashboard className="h-3.5 w-3.5" />
                  {t.tabs.overview}
                </button>
                <button
                  onClick={() => setActiveTab('sync')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    activeTab === 'sync'
                      ? 'bg-indigo-500/18 text-indigo-300'
                      : 'hover:bg-white/5'
                  }`}
                  style={activeTab === 'sync' ? undefined : { color: 'var(--text-secondary)' }}
                >
                  <FolderGit2 className="h-3.5 w-3.5" />
                  {t.tabs.sync}
                  {changedCount > 0 && (
                    <span className="tabular-nums rounded-full bg-violet-500/25 px-1.5 py-px text-[10px] font-bold text-violet-300">
                      {changedCount}
                    </span>
                  )}
                </button>
                <button
                  onClick={() => setActiveTab('explorer')}
                  className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    activeTab === 'explorer'
                      ? 'bg-indigo-500/18 text-indigo-300'
                      : 'hover:bg-white/5'
                  }`}
                  style={activeTab === 'explorer' ? undefined : { color: 'var(--text-secondary)' }}
                >
                  <FolderSync className="h-3.5 w-3.5" />
                  {t.tabs.explorer}
                </button>
              </div>
              <span className="hidden text-[10px] font-medium text-emerald-400/75 lg:inline">
                {t.motto}
              </span>
            </nav>
          )}

          {/* Active workspace view */}
          <div className="min-h-0 flex-1 overflow-hidden">
            {activeTab === 'overview' && (
              <HostOverview
                onJumpToSync={(filter, mode) => {
                  setSyncJump({ filter, mode, nonce: Date.now() });
                  setActiveTab('sync');
                }}
              />
            )}
            {activeTab === 'sync' && (
              <SyncCenter
                key={syncJump.nonce}
                initialFilter={syncJump.filter ?? 'all'}
                initialMode={syncJump.mode}
              />
            )}
            {activeTab === 'explorer' && <DualExplorer />}
          </div>

          <ActivityDock />
        </main>
      </div>

      {/* Global Modals */}
      {siteModalOpen && <SiteModal key={editingSite?.id ?? 'new'} />}
      <SecurityModal />
      <ImportFileZillaModal />
      <CommandPalette />
      <DiffModal />
      <TrustPromptModal />
      <ProdGuardModal />
      <ToastStack />
    </div>
  );
}
export default App;
