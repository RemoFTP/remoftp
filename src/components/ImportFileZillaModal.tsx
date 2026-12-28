import { useEffect, useState } from 'react';
import { CheckSquare, FileUp, FolderOpen, ShieldCheck, Square, X } from 'lucide-react';
import { getDict } from '../i18n';
import { useAppStore } from '../store/useAppStore';
import type { FileZillaImportCandidate } from '../types/api';

export function ImportFileZillaModal() {
  const { prefs, importModalOpen, setImportModalOpen, refreshSites, scanSite, pushToast } = useAppStore();
  const t = getDict(prefs.language);

  const [xmlPath, setXmlPath] = useState<string | undefined>(undefined);
  const [candidates, setCandidates] = useState<FileZillaImportCandidate[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);

  const makeKey = (c: FileZillaImportCandidate) => `${c.name}|${c.host}|${c.port}`;

  const scan = async (customPath?: string) => {
    setLoading(true);
    try {
      const list = await window.remoAPI.importer.scanFileZilla(customPath);
      setCandidates(list);
      setSelected(new Set(list.map(makeKey)));
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
      setCandidates([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (importModalOpen) void scan(xmlPath);
  }, [importModalOpen]);

  if (!importModalOpen) return null;

  const handleImport = async () => {
    try {
      const imported = await window.remoAPI.importer.commitFileZilla(Array.from(selected), xmlPath);
      await refreshSites();
      for (const s of imported) void scanSite(s.id, false);
      pushToast(
        'success',
        prefs.language === 'fa'
          ? `${imported.length} هاست با رمزنگاری DPAPI وارد شد.`
          : `Imported ${imported.length} host(s) into encrypted vault.`,
      );
      setImportModalOpen(false);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
      <div className="card-elevated flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl animate-remo-in">
        <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex items-center gap-2">
            <FileUp className="h-4 w-4 text-cyan-400" />
            <div>
              <h2 className="text-sm font-semibold">{t.importModal.title}</h2>
              <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {t.importModal.subtitle}
              </p>
            </div>
          </div>
          <button onClick={() => setImportModalOpen(false)} className="rounded-lg p-1 hover:bg-white/10">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          <button
            onClick={async () => {
              const p = await window.remoAPI.dialogs.pickFileZillaXml();
              if (p) {
                setXmlPath(p);
                await scan(p);
              }
            }}
            className="flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs hover:bg-white/5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            {t.importModal.scanAgain}
          </button>

          {loading ? (
            <p className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              {t.common.loading}
            </p>
          ) : candidates.length === 0 ? (
            <p className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              {t.importModal.empty}
            </p>
          ) : (
            candidates.map((c) => {
              const key = makeKey(c);
              const checked = selected.has(key);
              return (
                <button
                  key={key}
                  onClick={() =>
                    setSelected((prev) => {
                      const next = new Set(prev);
                      if (next.has(key)) next.delete(key);
                      else next.add(key);
                      return next;
                    })
                  }
                  className="flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-start text-xs hover:bg-white/5"
                  style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface-2)' }}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {checked ? (
                      <CheckSquare className="h-4 w-4 shrink-0 text-indigo-400" />
                    ) : (
                      <Square className="h-4 w-4 shrink-0 opacity-45" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{c.name}</div>
                      <div className="font-mono-code truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {c.protocol.toUpperCase()} · {c.username}@{c.host}:{c.port}
                      </div>
                    </div>
                  </div>
                  {c.hasPassword && <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />}
                </button>
              );
            })
          )}
        </div>

        <div className="flex justify-end gap-2 border-t px-5 py-3" style={{ borderColor: 'var(--border-subtle)' }}>
          <button
            onClick={() => setImportModalOpen(false)}
            className="rounded-lg border px-4 py-1.5 text-xs"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {t.common.cancel}
          </button>
          <button
            onClick={() => void handleImport()}
            disabled={selected.size === 0}
            className="rounded-lg bg-indigo-500 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-40"
          >
            {t.importModal.importSelected} ({selected.size})
          </button>
        </div>
      </div>
    </div>
  );
}
