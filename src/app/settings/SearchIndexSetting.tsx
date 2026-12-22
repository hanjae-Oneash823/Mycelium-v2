import { lazy, Suspense, useRef, useState, type FormEvent } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { groupByFile, type RetrievalTrace } from '../../rag/ragContext';
import { switchVaultSearch } from '../../rag/ragIndex';
import type { MapSearch } from '../../rag/ragMapStore';
import { SourceList } from '../../rag/SourcesPanel';
import { Switch, TextButton } from '../../ui/controls';
import { SettingRow } from './SettingRow';
import { useSettingsStore } from './settingsStore';

/** The agent chat's map, loaded on its own because it brings three.js along. */
const VaultMapBox = lazy(() => import('../../rag/VaultMapBox').then((m) => ({ default: m.VaultMapBox })));
const MAP_SIZE = 'h-56 w-56';
const NO_SEARCHES: MapSearch[] = [];

interface SearchIndexSettingProps {
  vaultRoot: string;
  /** Opens a vault-relative file. */
  onOpenFile: (path: string) => void;
}

/** What chats can search: an on/off switch, the map, and a box to try a search yourself. */
export function SearchIndexSetting({ vaultRoot, onOpenFile }: SearchIndexSettingProps) {
  const isOn = useSettingsStore((state) => state.isRagEnabled);
  const [query, setQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Only this page's own search: the chat's searches stay on the chat's map. */
  const [searches, setSearches] = useState(NO_SEARCHES);
  /** Only the newest search may report. */
  const searchId = useRef(0);

  function clear() {
    searchId.current += 1;
    setIsSearching(false);
    setSearches(NO_SEARCHES);
    setError(null);
  }

  function change(next: boolean) {
    clear();
    switchVaultSearch(next, vaultRoot).catch((reason: unknown) => setError(`Couldn't switch vault search: ${String(reason)}`));
  }

  async function search(event: FormEvent) {
    event.preventDefault();
    const text = query.trim();
    if (!text || !isOn) return;
    clear();
    const id = searchId.current;
    setIsSearching(true);
    try {
      const trace = await invoke<RetrievalTrace>('rag_search', { vaultRoot, query: text });
      if (id === searchId.current) setSearches([{ trace, arrivedAt: performance.now() }]);
    } catch (reason: unknown) {
      if (id === searchId.current) setError(`Couldn't search: ${String(reason)}`);
    }
    if (id === searchId.current) setIsSearching(false);
  }

  const trace = searches[0]?.trace;
  return (
    <SettingRow
      label="Search index"
      description="Lets chats answer from your vault (RAG). Files are split into chunks and indexed locally; the ones that best match your message are sent to the agent with it."
      keywords="rag embeddings vector semantic ai vault search in chats"
      isTopAligned
      error={error}
      above={
        <div className="my-2 flex items-center gap-1.5 text-sm text-fg-prominent">
          <Switch label="Vault search in chats" isOn={isOn} onChange={change} />
          {isOn ? 'Chats can search your vault' : 'Chats can’t search your vault'}
        </div>
      }
      below={
        <div className="mt-4 flex max-w-[34rem] flex-col gap-3">
          <form onSubmit={(event) => void search(event)} className="flex gap-2">
            <input
              type="text"
              value={query}
              disabled={!isOn}
              spellCheck={false}
              placeholder="Try a search"
              aria-label="Try a vault search"
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                // Esc empties the box first; it only closes the page once there is nothing to clear.
                if (event.key !== 'Escape' || event.nativeEvent.isComposing || (!query && !trace)) return;
                event.stopPropagation();
                setQuery('');
                clear();
              }}
              className="w-full min-w-0 border border-border bg-transparent px-2 py-1 text-sm text-fg-prominent outline-none transition-colors duration-panel ease-panel placeholder:text-fg-faint focus:border-fg-prominent disabled:opacity-40"
            />
            <TextButton isSubmit isDisabled={!isOn || isSearching || !query.trim()}>{isSearching ? 'Searching…' : 'Search'}</TextButton>
          </form>
          <div role="status" className="flex justify-center text-sm">{trace && <SearchResults trace={trace} onOpenFile={onOpenFile} />}</div>
        </div>
      }
    >
      {/* Holds the map's place while it loads. */}
      <Suspense fallback={<div className={MAP_SIZE} />}>
        <VaultMapBox vaultRoot={vaultRoot} className={MAP_SIZE} searches={searches} />
      </Suspense>
    </SettingRow>
  );
}

/** "N results"; hovering or focusing it opens the list. One result per file, like the list's rows. */
function SearchResults({ trace, onOpenFile }: { trace: RetrievalTrace; onOpenFile: (path: string) => void }) {
  const files = groupByFile(trace.hits);
  if (files.length === 0) return <span className="text-fg-muted">— No results —</span>;
  return (
    <div className="group relative w-fit">
      <button type="button" className="text-fg-muted outline-none hover:text-fg-prominent focus-visible:underline group-hover:text-fg-prominent">
        — {files.length} {files.length === 1 ? 'result' : 'results'} —
      </button>
      {/* The top padding bridges the gap, so the pointer can move into the list without closing it. */}
      <div className="invisible absolute left-1/2 top-full -translate-x-1/2 z-20 w-96 max-w-[80vw] pt-1 opacity-0 transition-opacity duration-150 group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
        <div data-source-card className="border border-border bg-[var(--color-panel-bg)] p-2 text-fg-faint shadow-[var(--shadow-float)]">
          <SourceList files={files} onOpen={(target) => onOpenFile(target.split('#')[0])} />
        </div>
      </div>
    </div>
  );
}
