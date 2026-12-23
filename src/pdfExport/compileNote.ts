// Runs a note through Typst (src-tauri/src/commands/typst_pdf.rs).
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { noteToTypst, type ConvertOptions, type NoteImage } from './noteToTypst';
import type { PageLayout } from './pageLayout';
import { regionAt } from './typstText';

/** Sharp in print at full page width; camera originals would make a huge, slow PDF. */
const IMAGE_SHORT_EDGE_PX = 1600;
/** Each round drops what failed, so this is only reached if errors keep appearing in new places. */
const MAX_ROUNDS = 25;

interface CompileError {
  message: string;
  offsets: number[];
}

interface CompiledPdf {
  base64: string;
  images: { offset: number; page: number; x: number; y: number; width: number; height: number }[];
}

/** Everything needed to write exactly the PDF that was previewed. */
interface CompileInput extends Record<string, unknown> {
  source: string;
  images: Record<string, string>;
  textBottom: number | null;
}

/** An image where it landed, in points from the top left of its page (0-based). */
export interface PlacedImage extends NoteImage {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ExportPreview {
  pdf: Uint8Array;
  images: PlacedImage[];
  page: PageLayout;
  hasCode: boolean;
  /** Shown as their source or a placeholder instead. */
  failedEquations: number;
  failedImages: number;
  input: CompileInput;
}

export interface ImageFile {
  path: string;
  /** Screen pixels; null if it couldn't be read. */
  naturalWidth: number | null;
}

export async function loadImageFile(path: string): Promise<ImageFile> {
  const small = await invoke<string | null>('image_thumbnail', { path, shortEdge: IMAGE_SHORT_EDGE_PX }).catch((error: unknown) => {
    console.warn(`[pdf export] using ${path} at full size`, error);
    return null;
  });
  const naturalWidth = await new Promise<number | null>((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image.naturalWidth || null);
    image.onerror = () => resolve(null);
    image.src = convertFileSrc(path);
  });
  return { path: small ?? path, naturalWidth };
}

function isCompileErrors(error: unknown): error is CompileError[] {
  return Array.isArray(error) && error.every((item) => typeof item?.message === 'string' && Array.isArray(item.offsets));
}

const POINTS_PER_MM = 72 / 25.4;

/** Typesets the note. An equation or image Typst rejects is replaced by its source, never the whole export's end. */
export async function compileNote(options: Omit<ConvertOptions, 'failed'>, files: ReadonlyMap<string, ImageFile>): Promise<ExportPreview> {
  const { page } = options;
  const textBottom = page.heightMm === null ? null : (page.heightMm - page.marginYMm) * POINTS_PER_MM;
  let failed: ReadonlySet<string> = new Set();
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const note = noteToTypst({ ...options, failed });
    const images = Object.fromEntries(note.images.flatMap(({ id, url }) => {
      const file = files.get(url);
      return file ? [[id, file.path]] : [];
    }));
    const input: CompileInput = { source: note.source, images, textBottom };
    try {
      const compiled = await invoke<CompiledPdf>('typst_compile', input);
      const placed = compiled.images.flatMap(({ offset, ...place }) => {
        const id = regionAt(note.regions, [offset]);
        const image = note.images.find((candidate) => candidate.id === id);
        return image ? [{ ...image, ...place }] : [];
      });
      const isEquation = (id: string) => id.startsWith('math-');
      return {
        pdf: Uint8Array.from(atob(compiled.base64), (char) => char.charCodeAt(0)),
        images: placed,
        page,
        hasCode: note.hasCode,
        failedEquations: [...failed].filter(isEquation).length + note.regions.filter(({ id }) => id.endsWith('!')).length,
        failedImages: [...failed].filter((id) => !isEquation(id)).length,
        input,
      };
    } catch (error: unknown) {
      if (!isCompileErrors(error)) throw error;
      const culprits = error
        .map(({ offsets }) => regionAt(note.regions, offsets))
        .filter((id): id is string => id !== null && !failed.has(id));
      if (culprits.length === 0) throw new Error(error[0]?.message ?? 'Typst could not lay out this note');
      failed = new Set([...failed, ...culprits]);
    }
  }
  throw new Error('Too many parts of this note could not be laid out');
}

/** False when a file is already there and `isReplacing` is off. */
export function writePdf(input: CompileInput, path: string, isReplacing: boolean): Promise<boolean> {
  return invoke<boolean>('typst_export', { ...input, path, overwrite: isReplacing });
}
