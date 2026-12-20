// Runnable check for the quick-add @ notation: `node --experimental-strip-types src/planner/quickAddMentions.check.ts`
import { mentionQueryAt, withoutMention } from './quickAddMentions.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`quickAddMentions check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

// Query: text after the last @ before the cursor, closed by a space.
equal(mentionQueryAt('read @arc', 9), 'arc', 'open mention');
equal(mentionQueryAt('read @', 6), '', 'a bare @ lists everything');
equal(mentionQueryAt('read @arc paper', 15), null, 'a space ends the mention');
equal(mentionQueryAt('read paper', 10), null, 'no @ means no mention');
equal(mentionQueryAt('read @arc paper', 9), 'arc', 'only text before the cursor counts');

// Removal keeps the rest of the title.
equal(withoutMention('read @arc', 9), 'read ', 'trailing mention is dropped');
equal(withoutMention('@arc paper', 4), 'paper', 'leading mention is dropped and the start trimmed');

console.log('quickAddMentions: ok');
