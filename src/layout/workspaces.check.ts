import { AGENT_TAB_ID, MAX_SPLIT_PANES, cleanSplits, emptyWorkspace, exitSplit, joinSplit, leaveSplit, remapWorkspace, removeFromWorkspace, reorderPane } from './workspaces.ts';
import { sidebarTabOrder } from './tabGroups.ts';

const note = '/vault/note.md';
const workspace = { ...emptyWorkspace('Example'), tabs: [note], active: AGENT_TAB_ID, flagged: [note] };
const closed = removeFromWorkspace(workspace, () => true);
const fallback = removeFromWorkspace({ ...workspace, active: note }, () => true);
if (fallback.active !== AGENT_TAB_ID) throw new Error('Closing the last tab should fall back to Agent');

if (closed.active !== AGENT_TAB_ID || closed.tabs.length !== 0 || closed.flagged.length) {
  throw new Error('Close All should clear file tabs and their flags while keeping Agent selected');
}
console.log('workspace checks passed');

// --- split views ---
const [a, b, c, d, e] = ['a', 'b', 'c', 'd', 'e'].map((name) => `/vault/${name}.md`);
const five = { ...emptyWorkspace('Split'), tabs: [a, b, c, d, e], active: a };
function expect(isOk: boolean, message: string): void {
  if (!isOk) throw new Error(message);
}

const paired = joinSplit(five, b, a);
expect(JSON.stringify(paired.splits) === JSON.stringify([[a, b]]) && paired.active === b, 'Dropping b on a pairs them and focuses b');
const full = joinSplit(joinSplit(joinSplit(paired, c, a), d, b), e, a);
expect(full.splits[0].length === MAX_SPLIT_PANES && !full.splits[0].includes(e), 'A split stops at four panes');
expect(joinSplit(paired, AGENT_TAB_ID, a) === paired, 'Agent never joins a split');

const moved = joinSplit(joinSplit(paired, d, c), b, c);
expect(JSON.stringify(moved.splits) === JSON.stringify([[c, d, b]]), 'Joining another split leaves the old one, dissolving it at one pane');

const closedPane = removeFromWorkspace({ ...joinSplit(paired, c, a), active: b }, (id) => id === b);
expect(JSON.stringify(closedPane.splits) === JSON.stringify([[a, c]]) && closedPane.active === a, 'Closing a pane focuses its split sibling');
expect(removeFromWorkspace(paired, (id) => id === a).splits.length === 0, 'A split down to one pane dissolves');

expect(leaveSplit(paired, a).splits.length === 0, 'Leaving a pair dissolves it');
expect(exitSplit(joinSplit(paired, c, a), c).splits.length === 0, 'Exit split view dissolves the whole split');
expect(JSON.stringify(reorderPane(paired, a, b, true).splits) === JSON.stringify([[b, a]]), 'Panes reorder within their split');
expect(remapWorkspace(paired, (id) => (id === a ? '/vault/z.md' : id)).splits[0][0] === '/vault/z.md', 'Renames follow into splits');
expect(cleanSplits([[a, b], [b, c]], [a, b, c]).length === 1, 'A tab never sits in two splits');
console.log('split checks passed');
const order = sidebarTabOrder([a, b, c, d], [[c, a]]);
expect(JSON.stringify(order) === JSON.stringify([AGENT_TAB_ID, c, b, d]), 'Shortcuts walk Agent, each split once, then the rest');
console.log('tab order checks passed');
