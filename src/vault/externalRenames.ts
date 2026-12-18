// Which files in one watcher batch were renamed outside the app (an agent's `mv`, Finder), so open
// tabs can follow them. Pure, for `externalRenames.check.ts`.

export interface VaultChangeEvent {
  path: string;
  kind: 'created' | 'modified' | 'removed';
  /** Set by the watcher when notify paired the rename itself (watcher/mod.rs). */
  from?: string;
}

export interface Rename {
  from: string;
  to: string;
}

const extension = (path: string): string => path.slice(path.lastIndexOf('.'));

/** Paired renames first; otherwise one removed and one created file of the same type in the
 *  batch count as a rename, which is how macOS reports one. */
export function externalRenames(events: readonly VaultChangeEvent[]): Rename[] {
  const paired = events.flatMap((event) => (event.from ? [{ from: event.from, to: event.path }] : []));
  if (paired.length > 0) return paired;
  const removed = events.filter((event) => event.kind === 'removed');
  const created = events.filter((event) => event.kind === 'created');
  // ponytail: one pair per 250ms batch; several renames at once are left to the reconcile pass.
  if (removed.length !== 1 || created.length !== 1) return [];
  const [from, to] = [removed[0].path, created[0].path];
  return extension(from) === extension(to) ? [{ from, to }] : [];
}
