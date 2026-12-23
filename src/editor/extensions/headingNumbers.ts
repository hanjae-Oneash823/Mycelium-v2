import type { Tree } from '@lezer/common';
import { HEADING_LEVEL } from './markdownHeadingUtils.ts';

interface OpenHeading {
  level: number;
  count: number;
}

/** Outline numbers ("1", "1.1", "2") for heading levels in document order. Depth comes from nesting,
 *  not the raw level: a note that starts at `##` starts at 1, and a skipped level adds no zero. */
export function numberHeadings(levels: readonly number[]): string[] {
  let path: OpenHeading[] = [];
  return levels.map((level) => {
    const parents = path.filter((open) => open.level < level);
    // `path` runs shallow to deep, so this is the previous sibling, if there is one.
    const sibling = path[parents.length];
    path = [...parents, { level, count: (sibling?.count ?? 0) + 1 }];
    return path.map((open) => open.count).join('.');
  });
}

/** Decorations rebuild on every cursor move, but the tree only changes with the text. */
const cache = new WeakMap<Tree, ReadonlyMap<number, string>>();

/** Each heading's number, keyed by the heading's start position. */
export function headingNumbers(tree: Tree): ReadonlyMap<number, string> {
  const cached = cache.get(tree);
  if (cached) return cached;

  const headings: { from: number; level: number }[] = [];
  tree.iterate({
    enter: (node) => {
      // A markdown code block has headings of its own.
      if (node.name === 'FencedCode') return false;
      const level = HEADING_LEVEL[node.name];
      if (level !== undefined) headings.push({ from: node.from, level });
      return undefined;
    },
  });
  const labels = numberHeadings(headings.map(({ level }) => level));
  const numbers = new Map(headings.map(({ from }, index) => [from, labels[index]]));
  cache.set(tree, numbers);
  return numbers;
}
