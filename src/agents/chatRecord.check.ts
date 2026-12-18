// Runnable check: `node --experimental-strip-types src/agents/chatRecord.check.ts`
import { recordLine, replayRecord } from './chatRecord.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`chatRecord check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

const codex = [
  recordLine({ user: { id: 'local-1', text: 'list files' } }),
  recordLine({ codex: { id: 'c1', type: 'commandExecution', command: 'ls', aggregatedOutput: 'a.md' } }),
  recordLine({ codex: { id: 'm1', type: 'agentMessage', text: 'One file.' } }),
  '{"codex": {"id": "cut short', // a crash mid-write
  '',
].join('\n');
const codexChat = replayRecord(codex);
equal(codexChat.items.map((item) => item.kind), ['user', 'tool', 'text'], 'codex: user, tool, reply; a broken line is skipped');
equal(codexChat.items[1].kind === 'tool' && [codexChat.items[1].name, codexChat.items[1].result], ['Bash', 'a.md'], 'codex command shows as Bash');

const step = (fields: object) => ({ event: 'step_update', step_update: { conversation_id: 'c', ...fields } });
const agy = [
  recordLine({ user: { id: 'local-1', text: 'go' } }),
  recordLine({ agy: step({ step_index: 1, state: 'DONE', step_type: 'tool', tool_name: 'run_command', tool_info: { parameters: { CommandLine: 'ls' } } }) }),
  recordLine({ agyOutput: { step: 1, output: 'spilled' } }),
  recordLine({ agy: step({ step_index: 2, state: 'ACTIVE', step_type: 'agent_response', text_delta: 'h' }) }),
  recordLine({ agy: step({ step_index: 2, state: 'DONE', step_type: 'agent_response', text_delta: 'i' }) }),
  recordLine({ agy: step({ step_index: 3, state: 'ACTIVE', step_type: 'agent_response', text_delta: 'unfinish' }) }),
].join('\n');
const agyChat = replayRecord(agy);
equal(agyChat.items.map((item) => item.kind), ['user', 'tool', 'text'], 'agy: user, tool, reply');
equal(agyChat.items[1].kind === 'tool' && agyChat.items[1].result, 'spilled', 'agy spilled output fills its tool');
equal(agyChat.items[2].kind === 'text' && agyChat.items[2].text, 'hi', 'agy deltas join into the reply');
equal([agyChat.isWorking, agyChat.streamingText], [false, ''], 'a run cut off mid-turn replays settled');

console.log('chatRecord check passed');
