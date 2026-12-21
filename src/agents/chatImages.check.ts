// Runnable check: `node --experimental-strip-types src/agents/chatImages.check.ts`
import { splitChatImages } from './chatImages.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`chatImages check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

equal(splitChatImages('what is this'), { text: 'what is this', images: [] }, 'plain text untouched');
equal(
  splitChatImages("look at this '/v/attachments/pasted-image.png' and '/v/attachments/b.JPG'"),
  { text: 'look at this and', images: ['/v/attachments/pasted-image.png', '/v/attachments/b.JPG'] },
  'quoted image paths pulled out',
);
equal(splitChatImages("'/v/a.png'"), { text: '', images: ['/v/a.png'] }, 'image only');
equal(splitChatImages("cat '/v/notes.md'"), { text: "cat '/v/notes.md'", images: [] }, 'non-image path stays');
console.log('chatImages check passed');
