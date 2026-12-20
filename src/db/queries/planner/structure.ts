import type Database from '@tauri-apps/plugin-sql';
import { ulid } from 'ulid';
import type { EntityStatus, Project } from './types.ts';
import { fromBool, nowIso, patchRow, toBool } from './util.ts';

interface ProjectRow {
  id: string;
  parent_id: string | null;
  name: string;
  icon: string;
  color_hex: string | null;
  description: string;
  status: EntityStatus;
  start_date: string | null;
  end_date: string | null;
  sort_order: number | null;
  is_pinned: number;
  pin_order: number | null;
  created_at: string;
}

const toProject = (row: ProjectRow): Project => ({
  id: row.id, parentId: row.parent_id, name: row.name, icon: row.icon, colorHex: row.color_hex, description: row.description,
  status: row.status, startDate: row.start_date, endDate: row.end_date, sortOrder: row.sort_order, isPinned: toBool(row.is_pinned), pinOrder: row.pin_order,
  createdAt: row.created_at,
});

/** `id` and every project under it, at any depth. */
const SUBTREE = `WITH RECURSIVE subtree(id) AS (SELECT ? UNION ALL SELECT p.id FROM projects p JOIN subtree s ON p.parent_id = s.id)`;

/** Ranked first among siblings, then in creation order. */
export async function listProjects(db: Database): Promise<Project[]> {
  const rows = await db.select<ProjectRow[]>('SELECT * FROM projects ORDER BY sort_order IS NULL, sort_order ASC, created_at ASC');
  return rows.map(toProject);
}

export interface NewProjectInput {
  name: string;
  parentId?: string | null;
  /** Omit to inherit the parent's color. */
  colorHex?: string | null;
  isPinned?: boolean;
}

/** Appends to the bottom of its siblings. */
export async function createProject(db: Database, input: NewProjectInput): Promise<Project> {
  const parentId = input.parentId ?? null;
  const [{ last }] = await db.select<{ last: number }[]>(
    'SELECT COALESCE(MAX(sort_order), 0) AS last FROM projects WHERE parent_id IS ?', [parentId],
  );
  const isPinned = input.isPinned ?? false;
  const project: Project = {
    id: ulid(), parentId, name: input.name, icon: '', colorHex: input.colorHex ?? null, description: '', status: 'active',
    startDate: null, endDate: null, sortOrder: last + 1, isPinned, pinOrder: isPinned ? await nextPinOrder(db) : null, createdAt: nowIso(),
  };
  await db.execute(
    `INSERT INTO projects (id, parent_id, name, icon, color_hex, description, status, sort_order, is_pinned, pin_order, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [project.id, project.parentId, project.name, project.icon, project.colorHex, project.description, project.status,
      project.sortOrder, fromBool(project.isPinned), project.pinOrder, project.createdAt],
  );
  return project;
}

async function nextPinOrder(db: Database): Promise<number> {
  const [{ last }] = await db.select<{ last: number }[]>('SELECT COALESCE(MAX(pin_order), 0) AS last FROM projects WHERE is_pinned = 1');
  return last + 1;
}

/** Pinning puts the project last among the pinned; unpinning forgets its place. */
export async function setProjectPinned(db: Database, id: string, isPinned: boolean): Promise<void> {
  await db.execute('UPDATE projects SET is_pinned = ?, pin_order = ? WHERE id = ?', [fromBool(isPinned), isPinned ? await nextPinOrder(db) : null, id]);
}

/** Stores the ranking of the pinned projects: the first id gets 1, the next 2, and so on. */
export async function setPinOrder(db: Database, orderedIds: readonly string[]): Promise<void> {
  for (const [index, id] of orderedIds.entries()) {
    await db.execute('UPDATE projects SET pin_order = ? WHERE id = ?', [index + 1, id]);
  }
}

export type ProjectPatch = Partial<Pick<Project, 'name' | 'icon' | 'colorHex' | 'description' | 'status' | 'startDate' | 'endDate'>>;

export async function updateProject(db: Database, id: string, patch: ProjectPatch): Promise<void> {
  await patchRow(db, 'projects', id, {
    name: patch.name, icon: patch.icon, color_hex: patch.colorHex, description: patch.description, status: patch.status,
    start_date: patch.startDate, end_date: patch.endDate,
  });
}

/** Moves a project under another (null = top level). Refuses to move it into its own subtree, which would make a loop. */
export async function moveProject(db: Database, id: string, parentId: string | null): Promise<void> {
  if (parentId) {
    const [{ inside }] = await db.select<{ inside: number }[]>(`${SUBTREE} SELECT COUNT(*) AS inside FROM subtree WHERE id = ?`, [id, parentId]);
    if (inside > 0) throw new Error('A project cannot move inside itself or one of its subprojects.');
  }
  await db.execute('UPDATE projects SET parent_id = ? WHERE id = ?', [parentId, id]);
}

/** Sets the status of the project and every project under it. */
export async function cascadeProjectStatus(db: Database, id: string, status: EntityStatus): Promise<void> {
  await db.execute(`${SUBTREE} UPDATE projects SET status = ? WHERE id IN (SELECT id FROM subtree)`, [id, status]);
}

/** Stores a sibling ranking: the first id gets 1, the next 2, and so on. */
export async function setProjectOrder(db: Database, orderedIds: readonly string[]): Promise<void> {
  for (const [index, id] of orderedIds.entries()) {
    await db.execute('UPDATE projects SET sort_order = ? WHERE id = ?', [index + 1, id]);
  }
}

/** Deletes one project without losing anything under it: its subprojects, tasks and routines move up to its parent. */
export async function deleteProject(db: Database, id: string): Promise<void> {
  const [row] = await db.select<{ parent_id: string | null }[]>('SELECT parent_id FROM projects WHERE id = ?', [id]);
  if (!row) return;
  // Children that inherited this project's color keep it: copy it down before they move (NULL stays NULL, which still inherits the same).
  await db.execute('UPDATE projects SET color_hex = (SELECT color_hex FROM projects WHERE id = ?) WHERE parent_id = ? AND color_hex IS NULL', [id, id]);
  await db.execute('UPDATE projects SET parent_id = ? WHERE parent_id = ?', [row.parent_id, id]);
  await db.execute('UPDATE nodes SET project_id = ? WHERE project_id = ?', [row.parent_id, id]);
  await db.execute('UPDATE routines SET project_id = ? WHERE project_id = ?', [row.parent_id, id]);
  await db.execute('DELETE FROM projects WHERE id = ?', [id]);
}
