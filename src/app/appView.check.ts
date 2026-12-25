import { toggledView, viewAfterOpeningFile, type AppView } from './appView.ts';

function expect(isOk: boolean, message: string): void {
  if (!isOk) throw new Error(message);
}

expect(toggledView(null, 'planner', false) === 'planner', 'a button opens its view');
expect(toggledView('planner', 'planner', false) === null, 'and closes it again');
expect(toggledView('planner', 'planner', true) === 'planner', 'under Settings the view is revealed, not closed');
expect(toggledView('health', 'planner', true) === 'planner', 'another view replaces the current one');
expect(toggledView('health', 'planner', false) === 'planner', 'with or without Settings');

const kept = (['graph', 'graph2D', 'sticky', 'bubble', 'planner', 'health', 'lab'] satisfies AppView[]).filter((view) => viewAfterOpeningFile(view) === view);
expect(kept.join() === 'graph,graph2D,sticky', 'only the graphs and the sticky board stay when a file opens');
expect(viewAfterOpeningFile('planner') === null && viewAfterOpeningFile(null) === null, 'the others give way to the file');
console.log('app view checks passed');
