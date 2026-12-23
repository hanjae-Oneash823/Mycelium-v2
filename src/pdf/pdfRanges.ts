// Byte-range loading for pdf.js. No bundler-only imports, so the check script runs in node.
import { PDFDataRangeTransport } from 'pdfjs-dist/legacy/build/pdf.mjs';

/** pdf.js asks for the file in multiples of this. Its default is 64 KB; 128 halves the requests on real PDFs, while 256
 *  reads far more than needed when page dictionaries are scattered through the file (pdf.js visits them all on open). */
export const RANGE_CHUNK_BYTES = 128 * 1024;
const PARTIAL_CONTENT = 206;

interface RangeRead {
  bytes: Uint8Array;
  /** Size of the whole file. */
  total: number;
}

/** Reads bytes `begin`–`end` (exclusive; clipped to the file's end). Tauri's asset protocol
 *  sends at most 1000 KB per response, so this keeps asking until the range is complete. */
export async function readRange(url: string, begin: number, end: number, signal: AbortSignal): Promise<RangeRead> {
  const bytes = new Uint8Array(end - begin);
  let filled = 0;
  let total: number;
  do {
    const start = begin + filled;
    const response = await fetch(url, { headers: { Range: `bytes=${start}-${end - 1}` }, signal });
    const contentRange = /^bytes (\d+)-\d+\/(\d+)$/.exec(response.headers.get('Content-Range') ?? '');
    if (response.status !== PARTIAL_CONTENT || !contentRange || Number(contentRange[1]) !== start) {
      throw new Error(`no partial response for bytes ${start}-${end - 1} (status ${response.status})`);
    }
    const part = new Uint8Array(await response.arrayBuffer());
    if (part.length === 0) throw new Error(`empty response for bytes ${start}-${end - 1}`);
    bytes.set(part, filled);
    filled += part.length;
    total = Number(contentRange[2]);
  } while (begin + filled < Math.min(end, total));
  return { bytes: bytes.subarray(0, filled), total };
}

/** pdf.js has no way to report a failed range: the read would just wait forever. A detached
 *  buffer makes its own stream code throw, which rejects whatever was waiting on the range. */
function unreadableChunk(): Uint8Array {
  const chunk = new Uint8Array(1);
  structuredClone(chunk.buffer, { transfer: [chunk.buffer] });
  return chunk;
}

/** Feeds pdf.js the parts of the file it asks for, as it asks for them. */
export class AssetRangeTransport extends PDFDataRangeTransport {
  constructor(
    private readonly url: string,
    first: RangeRead,
    private readonly controller: AbortController,
  ) {
    super(first.total, first.bytes, first.bytes.length === first.total);
  }

  override requestDataRange(begin: number, end: number): void {
    const { signal } = this.controller;
    readRange(this.url, begin, end, signal)
      .then(({ bytes, total }) => {
        if (total !== this.length) throw new Error('the file changed on disk while it was open');
        return bytes;
      })
      .catch((error: unknown) => {
        if (!signal.aborted) console.error(`[pdf] failed to read bytes ${begin}-${end}`, error);
        return unreadableChunk();
      })
      .then((bytes) => {
        // Once aborted, pdf.js has dropped the reader and would throw on late data.
        if (!signal.aborted) this.onDataRange(begin, bytes);
      });
  }

  override abort(): void {
    this.controller.abort();
  }
}
