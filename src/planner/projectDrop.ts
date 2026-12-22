import type { Project } from '../db/queries/planner/types.ts';
import { ancestry, childrenOf, subtreeIds } from './projectTree.ts';

type TreeProject = Pick<Project, 'id' | 'parentId'>;

export type DropZone = 'before' | 'inside' | 'after';
export interface ProjectDrop {
  targetId: string;
  zone: DropZone;
}

/** The share of a row's height, at its top and at its bottom, that means "between" rather than "inside". */
const EDGE_SHARE = 0.28;

/** What releasing `offsetY` px down a row means. Below a row that shows children is its first child's place, so there it counts as inside. */
export function dropZoneAt(offsetY: number, height: number, hasShownChildren: boolean): DropZone {
  if (offsetY < height * EDGE_SHARE) return 'before';
  if (offsetY > height * (1 - EDGE_SHARE) && !hasShownChildren) return 'after';
  return 'inside';
}

/** The new parent and full sibling order after a drop, or null when it would change nothing or make a loop. */
export function planDrop(projects: readonly TreeProject[], draggedId: string, { targetId, zone }: ProjectDrop): { parentId: string | null; orderedIds: string[] } | null {
  const dragged = projects.find((project) => project.id === draggedId);
  const target = projects.find((project) => project.id === targetId);
  if (!dragged || !target || subtreeIds(projects, draggedId).has(targetId)) return null;

  const parentId = zone === 'inside' ? target.id : target.parentId;
  if (zone === 'inside' && dragged.parentId === parentId) return null;
  const current = childrenOf(projects, parentId).map((project) => project.id);
  const others = current.filter((id) => id !== draggedId);
  const index = zone === 'inside' ? others.length : others.indexOf(targetId) + (zone === 'after' ? 1 : 0);
  const orderedIds = [...others.slice(0, index), draggedId, ...others.slice(index)];
  if (dragged.parentId === parentId && orderedIds.join() === current.join()) return null;
  return { parentId, orderedIds };
}

/** The projects matching `isMatch` plus every parent above them, so a filtered tree never loses the path to a match. */
export function withAncestors<T extends TreeProject>(projects: readonly T[], isMatch: (project: T) => boolean): T[] {
  const kept = new Set(projects.filter(isMatch).flatMap((project) => ancestry(projects, project.id)));
  return projects.filter((project) => kept.has(project));
}
