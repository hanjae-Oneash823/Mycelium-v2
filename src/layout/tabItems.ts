import type { NoteSummary } from '../db/queries/notes';
import { isPdfPath } from '../pdf/pdfFiles';
import { CANVAS_EXTENSION } from '../vault/canvasTypes';
import { isDocPath } from '../vault/docTypes';
import { titleFromPath } from '../vault/noteTitle';
import { toRelativePath } from '../vault/syncEngine';
import type { TabItem, TabKind } from './TabBar';

/** A file tab's kind as far as its path tells; a hub is only known from the index. */
export function kindOfPath(path: string): Exclude<TabKind, 'hub'> {
  return path.endsWith(CANVAS_EXTENSION) ? 'canvas' : isDocPath(path) ? 'document' : isPdfPath(path) ? 'pdf' : 'note';
}

/** The folder a vault-relative path is in ('' at the root). */
export function folderOf(relativePath: string): string {
  return relativePath.slice(0, Math.max(0, relativePath.lastIndexOf('/')));
}

/** The sidebar cards for a workspace's open tabs. */
export function buildTabItems(tabs: string[], flagged: string[], notes: NoteSummary[], vaultRoot: string): TabItem[] {
  const hubPaths = new Set(notes.filter((note) => note.isHub).map((note) => note.path));
  return tabs.map((id) => {
    const relativePath = toRelativePath(vaultRoot, id);
    return {
      id,
      label: titleFromPath(id),
      kind: hubPaths.has(relativePath) ? 'hub' : kindOfPath(id),
      closable: true,
      isFlagged: flagged.includes(id),
      folderPath: folderOf(relativePath),
    };
  });
}
