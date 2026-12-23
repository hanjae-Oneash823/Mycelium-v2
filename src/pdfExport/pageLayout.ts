// Page sizes and margins, shared by the Typst source and the preview's image handles.

export const PAGE_SIZES = ['a4', 'letter', 'a5', 'long'] as const;
export type PageSize = (typeof PAGE_SIZES)[number];
export type ColumnCount = 1 | 2;

interface PageShape {
  widthMm: number;
  /** Null: one page as tall as the note. */
  heightMm: number | null;
}

const SHAPES: Record<PageSize, PageShape> = {
  a4: { widthMm: 210, heightMm: 297 },
  letter: { widthMm: 215.9, heightMm: 279.4 },
  a5: { widthMm: 148, heightMm: 210 },
  long: { widthMm: 210, heightMm: null },
};

const POINTS_PER_MM = 72 / 25.4;

export interface PageLayout extends PageShape {
  columns: ColumnCount;
  marginXMm: number;
  marginYMm: number;
  gutterMm: number;
  /** The full text width, across both columns. Image sizes are percentages of this. */
  textWidthMm: number;
  textWidthPt: number;
  fontSizePt: number;
}

export function pageLayout(pageSize: PageSize, columns: ColumnCount): PageLayout {
  const shape = SHAPES[pageSize];
  // A page without an end has nothing to balance a second column against.
  const usable: ColumnCount = shape.heightMm === null ? 1 : columns;
  const isSmall = pageSize === 'a5';
  const marginXMm = isSmall ? 14 : usable === 2 ? 17 : 24;
  const textWidthMm = shape.widthMm - 2 * marginXMm;
  return {
    ...shape,
    columns: usable,
    marginXMm,
    marginYMm: isSmall ? 14 : 20,
    gutterMm: isSmall ? 5 : 7,
    textWidthMm,
    textWidthPt: textWidthMm * POINTS_PER_MM,
    fontSizePt: isSmall || usable === 2 ? 9 : 10,
  };
}
