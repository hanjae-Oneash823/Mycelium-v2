import type { Project } from '../db/queries/planner/types';

/** Past this many pinned projects the dashboard's sprint box warns that nothing stands out any more. */
export const SPRINT_SOFT_LIMIT = 5;

/** Pinned projects that are still active, hand-ranked first and then in creation order: the sprint box's cards. */
export const pinnedProjects = (projects: readonly Project[]): Project[] =>
  projects
    .filter((project) => project.isPinned && project.status === 'active')
    .sort((a, b) => (a.pinOrder ?? Infinity) - (b.pinOrder ?? Infinity) || a.createdAt.localeCompare(b.createdAt));
