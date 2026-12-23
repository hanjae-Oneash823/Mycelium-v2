import { useEffect, useRef, useState } from 'react';
import { useSettingsStore } from '../app/settings/settingsStore';
import { compileNote, loadImageFile, type ExportPreview, type ImageFile } from './compileNote';
import type { ImageWidths } from './exportSettings';
import { noteToTypst, type ConvertOptions, type NoteImage } from './noteToTypst';
import type { ExportLook } from './typstTemplate';
import { pageLayout, type ColumnCount, type PageSize } from './pageLayout';

/** Settles a slider drag into one compile. */
const COMPILE_DELAY_MS = 120;
export const MIN_IMAGE_PERCENT = 5;

interface PreviewOptions extends ExportLook {
  title: string;
  sections: ConvertOptions['sections'];
  columns: ColumnCount;
  pageSize: PageSize;
  widths: ImageWidths;
  resolveImage: (url: string) => string;
}

interface PreviewState {
  /** The last good one stays up while the next compiles. */
  preview: ExportPreview | null;
  error: string | null;
  isBusy: boolean;
}

/** As wide on the page as in the editor, relative to the text; halved for a column. */
function defaultPercent(image: NoteImage, file: ImageFile | undefined, noteWidthPx: number, columns: ColumnCount): number {
  const widthPx = image.widthPx ?? file?.naturalWidth ?? noteWidthPx;
  return Math.max(MIN_IMAGE_PERCENT, (Math.min(1, widthPx / noteWidthPx) * 100) / columns);
}

export function usePdfPreview({ title, sections, columns, pageSize, font, codeBackground, widths, resolveImage }: PreviewOptions): PreviewState {
  const [state, setState] = useState<PreviewState>({ preview: null, error: null, isBusy: true });
  const filesRef = useRef<ReadonlyMap<string, ImageFile>>(new Map());
  const resolveRef = useRef(resolveImage);
  resolveRef.current = resolveImage;

  useEffect(() => {
    let isStale = false;
    setState((current) => ({ ...current, isBusy: true }));

    async function run() {
      const { isHeadingNumbersOn, noteWidthPx } = useSettingsStore.getState();
      const page = pageLayout(pageSize, columns);
      const base = { title, sections, page, look: { font, codeBackground }, hasHeadingNumbers: isHeadingNumbersOn };
      const { images } = noteToTypst({ ...base, failed: new Set(), widthOf: () => ({ percent: 100, isFixed: false }) });
      const missing = [...new Set(images.map(({ url }) => url))].filter((url) => !filesRef.current.has(url));
      const loaded = await Promise.all(missing.map(async (url) => [url, await loadImageFile(resolveRef.current(url))] as const));
      filesRef.current = new Map([...filesRef.current, ...loaded]);
      if (isStale) return;
      const files = filesRef.current;
      const widthOf = (image: NoteImage) => {
        const picked = widths[image.key];
        return picked === undefined
          ? { percent: defaultPercent(image, files.get(image.url), noteWidthPx, page.columns), isFixed: false }
          : { percent: picked, isFixed: true };
      };
      const preview = await compileNote({ ...base, widthOf }, files);
      if (!isStale) setState({ preview, error: null, isBusy: false });
    }

    const timer = window.setTimeout(() => {
      run().catch((error: unknown) => {
        console.error('[pdf export] preview failed', error);
        if (!isStale) setState((current) => ({ ...current, error: error instanceof Error ? error.message : String(error), isBusy: false }));
      });
    }, COMPILE_DELAY_MS);
    return () => {
      isStale = true;
      window.clearTimeout(timer);
    };
  }, [title, sections, columns, pageSize, font, codeBackground, widths]);

  return state;
}
