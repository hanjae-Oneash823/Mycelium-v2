import { listen } from '@tauri-apps/api/event';
import { create } from 'zustand';
import type { RetrievalTrace } from './ragContext';

export interface MapSearch {
  trace: RetrievalTrace;
  /** performance.now() when it arrived: the map's reveal runs from here. */
  arrivedAt: number;
}

interface RagMapState {
  /** The agent's searches for the current answer, oldest first (VaultMapBox draws them). */
  searches: MapSearch[];
  addSearch: (trace: RetrievalTrace) => void;
  clearSearches: () => void;
}

export const useRagMapStore = create<RagMapState>((set) => ({
  searches: [],
  addSearch: (trace) => set((state) => ({ searches: [...state.searches, { trace, arrivedAt: performance.now() }] })),
  clearSearches: () => set({ searches: [] }),
}));

// Only the agent's own `vault_search` calls (Rust agent_mcp.rs) light the map, not the pre-search.
void listen<RetrievalTrace>('agent-vault-search', (event) => useRagMapStore.getState().addSearch(event.payload))
  .catch((error: unknown) => console.error('[rag] map listener failed', error));
