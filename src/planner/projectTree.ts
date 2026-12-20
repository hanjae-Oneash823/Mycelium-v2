import type { Project } from '../db/queries/planner/types.ts';

/** Drawn for a project when neither it nor any ancestor has a color. */
export const DEFAULT_PROJECT_COLOR = '#b0b0a8';

type TreeProject = Pick<Project, 'id' | 'parentId'>;

/** The project, then its parent, up to the top level. Stops at a missing parent or a loop instead of running forever. */
export function ancestry<T extends TreeProject>(projects: readonly T[], id: string | null): T[] {
  const byId = new Map(projects.map((project) => [project.id, project]));
  const chain: T[] = [];
  for (let current = id ? byId.get(id) : undefined; current && !chain.includes(current); current = current.parentId ? byId.get(current.parentId) : undefined) {
    chain.push(current);
  }
  return chain;
}

/** The top-level project `id` sits under (itself when it is top level); null for no project. */
export function rootOf<T extends TreeProject>(projects: readonly T[], id: string | null): T | null {
  const chain = ancestry(projects, id);
  return chain[chain.length - 1] ?? null;
}

/** The project's own color, else the nearest ancestor's, else `fallback` (also used for no project at all). */
export function projectColor(projects: readonly Pick<Project, 'id' | 'parentId' | 'colorHex'>[], id: string | null, fallback = DEFAULT_PROJECT_COLOR): string {
  return ancestry(projects, id).find((project) => project.colorHex)?.colorHex ?? fallback;
}

/** Names from the top level down: `FGL Internship / LORIS`. */
export function projectPath(projects: readonly Pick<Project, 'id' | 'parentId' | 'name'>[], id: string | null): string {
  return ancestry(projects, id).map((project) => project.name).reverse().join(' / ');
}

export function childrenOf<T extends TreeProject>(projects: readonly T[], parentId: string | null): T[] {
  return projects.filter((project) => project.parentId === parentId);
}

/** `id` and every project under it, at any depth. */
export function subtreeIds(projects: readonly TreeProject[], id: string): Set<string> {
  const ids = new Set([id]);
  for (let added = true; added;) {
    added = false;
    for (const project of projects) {
      if (project.parentId && ids.has(project.parentId) && !ids.has(project.id)) {
        ids.add(project.id);
        added = true;
      }
    }
  }
  return ids;
}

/** Every project in tree order (each parent before its children), with its depth: for indented pickers. */
export function flattenTree<T extends TreeProject>(projects: readonly T[]): { project: T; depth: number }[] {
  const rows: { project: T; depth: number }[] = [];
  const seen = new Set<string>();
  const visit = (parentId: string | null, depth: number) => {
    for (const project of childrenOf(projects, parentId)) {
      if (seen.has(project.id)) continue;
      seen.add(project.id);
      rows.push({ project, depth });
      visit(project.id, depth + 1);
    }
  };
  visit(null, 0);
  return rows;
}
