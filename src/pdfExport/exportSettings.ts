// What the export popup remembers: the page options for every note, and image sizes for each one.
import { documentDir } from '@tauri-apps/api/path';
import { getAppConfig, updateAppConfig } from '../app/appConfig';
import { PAGE_SIZES, type ColumnCount, type PageSize } from './pageLayout';
import { CODE_BACKGROUNDS, FONT_STYLES, type ExportLook } from './typstTemplate';

const PREFERENCE = 'pdfExport';

export interface ExportSettings extends ExportLook {
  columns: ColumnCount;
  pageSize: PageSize;
  folder: string;
}

export async function loadExportSettings(): Promise<ExportSettings> {
  const config = await getAppConfig();
  const saved = (config.preferences?.[PREFERENCE] ?? {}) as Partial<Record<keyof ExportSettings, unknown>>;
  return {
    columns: saved.columns === 2 ? 2 : 1,
    pageSize: PAGE_SIZES.find((size) => size === saved.pageSize) ?? 'a4',
    font: FONT_STYLES.find((font) => font === saved.font) ?? 'serif',
    codeBackground: CODE_BACKGROUNDS.find((background) => background === saved.codeBackground) ?? 'white',
    folder: typeof saved.folder === 'string' && saved.folder ? saved.folder : await documentDir(),
  };
}

export async function saveExportSettings(settings: ExportSettings): Promise<void> {
  await updateAppConfig((current) => ({ preferences: { ...current.preferences, [PREFERENCE]: settings } }));
}

/** Percent of the text width by image key. One and two columns are kept apart: a size rarely suits both. */
export type ImageWidths = Readonly<Record<string, number>>;

const widthsKey = (notePath: string, columns: ColumnCount) => `pdf-export-widths:${columns}:${notePath}`;

export function loadImageWidths(notePath: string, columns: ColumnCount): ImageWidths {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(widthsKey(notePath, columns)) ?? '{}');
    if (typeof parsed !== 'object' || parsed === null) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([, width]) => typeof width === 'number' && width > 0 && width <= 100));
  } catch (error: unknown) {
    console.warn('[pdf export] unreadable image sizes, using the defaults', error);
    return {};
  }
}

export function saveImageWidths(notePath: string, columns: ColumnCount, widths: ImageWidths): void {
  if (Object.keys(widths).length === 0) window.localStorage.removeItem(widthsKey(notePath, columns));
  else window.localStorage.setItem(widthsKey(notePath, columns), JSON.stringify(widths));
}
