import { invoke } from '@tauri-apps/api/core';

/** Mirrors the Rust `TabSession`: one vault's open tabs (absolute paths, in
 *  order, Home excluded) and which one was focused. Read only as the legacy
 *  source for a vault's first workspace — workspaces now live in the vault's
 *  database (db/queries/workspaces.ts). */
export interface TabSession {
  tabs: string[];
  active: string | null;
}

/** Mirrors the Rust `AppConfig` struct verbatim (snake_case — serde's
 *  default, not the camelCase Tauri applies to command arguments). */
export interface AppConfig {
  last_vault_path: string | null;
  recent_vaults: string[];
  font_family_id: string | null;
  font_size_px: number | null;
  sidebar_width_left: number | null;
  sidebar_width_right: number | null;
  theme_id: string | null;
  left_sidebar_hidden: boolean | null;
  right_sidebar_hidden: boolean | null;
  right_panel_layer: string | null;
  /** Keyed by vault path. */
  tab_sessions: Record<string, TabSession>;
  /** Unused since the Home dashboard was removed; kept so existing config files still parse. */
  user_name: string | null;
  /** How much time the top clock strip shows (a ClockRange); `null` means 24h. */
  clock_range: string | null;
  /** Agent chat text size, percent of default; `null` means 100. */
  chat_text_scale_pct: number | null;
  /** Vault search for the agent chat (retrieval + indexing); `null` means on. */
  rag_enabled: boolean | null;
  /** Settings-page values; typed, validated and defaulted by settingsValues.ts. */
  preferences: Record<string, unknown>;
}

export async function getAppConfig(): Promise<AppConfig> {
  return invoke<AppConfig>('get_app_config');
}

let writeQueue: Promise<unknown> = Promise.resolve();

/**
 * Reads the current config and merges in what `update` returns before writing,
 * so a caller that only knows about one or two fields can never silently drop
 * the rest. Writes run one at a time: two overlapping read-merge-write rounds
 * would otherwise lose the first one's change.
 */
export function updateAppConfig(update: (current: AppConfig) => Partial<AppConfig>): Promise<AppConfig> {
  const write = writeQueue.then(async () => {
    const current = await getAppConfig();
    const next = { ...current, ...update(current) };
    await invoke('set_app_config', { config: next });
    return next;
  });
  // A failed write is its caller's to handle; it must not block the ones behind it.
  writeQueue = write.catch(() => undefined);
  return write;
}

/** `updateAppConfig` for a change that doesn't depend on the current config. */
export function patchAppConfig(patch: Partial<AppConfig>): Promise<AppConfig> {
  return updateAppConfig(() => patch);
}
