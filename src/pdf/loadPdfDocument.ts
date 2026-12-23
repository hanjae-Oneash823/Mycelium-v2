import { convertFileSrc } from '@tauri-apps/api/core';
import { GlobalWorkerOptions, getDocument, type PDFDocumentLoadingTask, type PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { AssetRangeTransport, RANGE_CHUNK_BYTES, readRange } from './pdfRanges';

GlobalWorkerOptions.workerSrc = workerUrl;

// pdf.js's `getTextContent` reads a ReadableStream with `for await`, which
// WebKit (the macOS webview) doesn't support yet: without this, every text
// extraction (search in a PDF, RAG indexing) throws "undefined is not a function".
if (!(Symbol.asyncIterator in ReadableStream.prototype)) {
  Object.defineProperty(ReadableStream.prototype, Symbol.asyncIterator, {
    configurable: true,
    writable: true,
    value: async function* streamChunks<T>(this: ReadableStream<T>): AsyncGenerator<T> {
      const reader = this.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return;
          yield value;
        }
      } finally {
        reader.releaseLock();
      }
    },
  });
}

export interface PdfLoadingTask {
  promise: Promise<PDFDocumentProxy>;
  destroy(): Promise<void>;
}

/** Opens a PDF already in memory. The bytes are handed over to pdf.js. */
export function openPdfBytes(data: Uint8Array): PDFDocumentLoadingTask {
  return getDocument({ data });
}

/** Opens a PDF by reading only the parts pdf.js asks for, or the whole file if ranges don't work. */
export function loadPdfDocument(path: string): PdfLoadingTask {
  const url = convertFileSrc(path);
  const controller = new AbortController();
  let task: PDFDocumentLoadingTask | null = null;

  async function open(): Promise<PDFDocumentProxy> {
    const first = await readRange(url, 0, RANGE_CHUNK_BYTES, controller.signal).catch((error: unknown) => {
      if (!controller.signal.aborted) console.warn('[pdf] range read failed, loading the whole file', error);
      return null;
    });
    if (controller.signal.aborted) throw new Error('Loading aborted');
    task = first
      ? getDocument({
          range: new AssetRangeTransport(url, first, controller),
          rangeChunkSize: RANGE_CHUNK_BYTES,
          disableAutoFetch: true,
        })
      : getDocument({ url });
    return task.promise;
  }

  const promise = open();
  // Destroying mid-load rejects it, possibly with nobody listening any more.
  promise.catch(() => {});
  return {
    promise,
    destroy: async () => {
      controller.abort();
      await task?.destroy();
    },
  };
}
