// Runnable check: `node --experimental-strip-types src/vault/externalRenames.check.ts`
import { externalRenames } from './externalRenames.ts';

function equal(actual: unknown, expected: unknown, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`externalRenames check failed: ${message}\n  got      ${JSON.stringify(actual)}\n  expected ${JSON.stringify(expected)}`);
  }
}

equal(
  externalRenames([{ path: '/v/a.md', kind: 'removed' }, { path: '/v/b.md', kind: 'created', from: '/v/a.md' }]),
  [{ from: '/v/a.md', to: '/v/b.md' }],
  'a rename notify paired',
);
equal(
  externalRenames([{ path: '/v/b.md', kind: 'created' }, { path: '/v/a.md', kind: 'removed' }]),
  [{ from: '/v/a.md', to: '/v/b.md' }],
  'macOS: one unpaired remove and create',
);
equal(externalRenames([{ path: '/v/a.md', kind: 'removed' }, { path: '/v/b.pdf', kind: 'created' }]), [], 'different file types');
equal(externalRenames([{ path: '/v/a.md', kind: 'modified' }]), [], 'an edit');
equal(
  externalRenames([
    { path: '/v/a.md', kind: 'removed' }, { path: '/v/c.md', kind: 'removed' },
    { path: '/v/b.md', kind: 'created' }, { path: '/v/d.md', kind: 'created' },
  ]),
  [],
  'two at once: ambiguous',
);
console.log('externalRenames check passed');
