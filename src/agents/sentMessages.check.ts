// Runnable check: `node --experimental-strip-types src/agents/sentMessages.check.ts`
import { currentMessage, messageLabel } from './sentMessages.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`sentMessages check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const tops = [0, 500, 1000, 1600];
const at = (scrollTop: number) => currentMessage(tops, { scrollTop, clientHeight: 300, scrollHeight: 2000 });
equal(at(0), 0, 'top of the chat: the first message');
equal(at(450), 1, 'second message past the reading line (450 + 100)');
equal(at(350), 0, 'second message not yet at the reading line');
equal(at(1700), 3, 'at the bottom the last message in view counts, even below the line');
equal(currentMessage([200], { scrollTop: 0, clientHeight: 100, scrollHeight: 1000 }), 0, 'before the first message: still the first');
equal(currentMessage([], { scrollTop: 0, clientHeight: 100, scrollHeight: 100 }), -1, 'no messages');

equal(messageLabel('  hello\nsecond line'), 'hello', 'first line only');
equal(messageLabel('x'.repeat(100)).length, 80, 'cut with an ellipsis');
console.log('sentMessages check passed');
