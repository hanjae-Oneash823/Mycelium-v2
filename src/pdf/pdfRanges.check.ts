// Run: npx tsx src/pdf/pdfRanges.check.ts — real pdf.js over a fake asset protocol that caps responses like Tauri.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { AssetRangeTransport, RANGE_CHUNK_BYTES, readRange } from './pdfRanges';

function check(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}
function eq(actual: unknown, expected: unknown): void {
  check(JSON.stringify(actual) === JSON.stringify(expected), `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

const TAURI_MAX_BYTES = 1000 * 1024;
const PAGE_PADDING_BYTES = 2_500_000;
const PAGES = 3;
const URL = 'asset://localhost/test.pdf';

/** A PDF whose pages each say "page N" after a lot of padding. */
function buildPdf(): Uint8Array<ArrayBuffer> {
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${PAGES}/Kids[${Array.from({ length: PAGES }, (_, i) => `${4 + i * 2} 0 R`).join(' ')}]>>`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  for (let page = 1; page <= PAGES; page++) {
    const content = `${' '.repeat(PAGE_PADDING_BYTES)}BT /F1 12 Tf 10 10 Td (page ${page}) Tj ET`;
    objects.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Resources<</Font<</F1 3 0 R>>>>/Contents ${3 + page * 2} 0 R>>`);
    objects.push(`<</Length ${content.length}>>stream\n${content}\nendstream`);
  }
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = body.length;
    body += `${index + 1} 0 obj${object}endobj\n`;
    return offset;
  });
  const xref = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  return new TextEncoder().encode(`${body}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${xref}trailer<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${body.length}\n%%EOF`);
}

const file = buildPdf();
let sentBytes = 0;
let isBroken = false;
globalThis.fetch = async (_url, init) => {
  init?.signal?.throwIfAborted();
  if (isBroken) return new Response(null, { status: 404 });
  const [, from, to] = /bytes=(\d+)-(\d+)/.exec(new Headers(init?.headers).get('Range') ?? '')!.map(Number);
  const end = Math.min(to + 1, file.length, from + TAURI_MAX_BYTES);
  sentBytes += end - from;
  return new Response(file.slice(from, end), {
    status: 206,
    headers: { 'Content-Range': `bytes ${from}-${end - 1}/${file.length}` },
  });
};

// Past the cap and past the end of the file, the read still comes back complete.
const whole = await readRange(URL, 0, file.length + 10, new AbortController().signal);
eq(whole.total, file.length);
check(whole.bytes.length === file.length && whole.bytes.every((byte, index) => byte === file[index]), 'bytes differ');

async function open() {
  const controller = new AbortController();
  const first = await readRange(URL, 0, RANGE_CHUNK_BYTES, controller.signal);
  return getDocument({
    range: new AssetRangeTransport(URL, first, controller),
    rangeChunkSize: RANGE_CHUNK_BYTES,
    disableAutoFetch: true,
    verbosity: 0,
  });
}
async function pageText(task: Awaited<ReturnType<typeof open>>, page: number) {
  const content = await (await (await task.promise).getPage(page)).getTextContent();
  return content.items.map((item) => ('str' in item ? item.str : '')).join('');
}

sentBytes = 0;
const task = await open();
eq((await task.promise).numPages, PAGES);
eq(await pageText(task, 2), 'page 2');
check(sentBytes < file.length / 2 + RANGE_CHUNK_BYTES * 2, `opening and reading one page took ${sentBytes} of ${file.length} bytes`);

// Node runs pdf.js's worker in this process, where the worker's own leftover rejection would end the check.
const { process } = globalThis as unknown as { process: { on(event: string, listener: () => void): void } };
process.on('unhandledRejection', () => {});

// A read that fails later rejects instead of hanging (a hang would stall RAG indexing for good).
isBroken = true;
const realError = console.error;
let logged = 0;
console.error = () => { logged += 1; };
const timeout = new Promise<string>((resolve) => { setTimeout(() => resolve('hung'), 5000); });
const outcome = await Promise.race([pageText(task, 3).then((text) => `read "${text}"`, () => 'rejected'), timeout]);
console.error = realError;
eq(outcome, 'rejected');
check(logged > 0, 'the failure was not logged');
await task.destroy();

// Destroying with a read in flight settles quietly.
isBroken = false;
const closing = await open();
await closing.promise;
const pending = pageText(closing, 3).catch(() => 'cancelled');
await closing.destroy();
await Promise.race([pending, new Promise((resolve) => setTimeout(resolve, 200))]);
console.log('pdfRanges ok');
