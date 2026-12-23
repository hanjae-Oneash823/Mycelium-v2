import { useEffect, useState } from 'react';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { MAX_ZOOM } from './canvasConstants';

/** Thumbnail sizes (px, shorter edge). A card needing more shows the original. */
const THUMBNAIL_EDGES = [960, 1920];

/** The URL a card shows for its image: a thumbnail still sharp at full zoom, or the original when
 *  that's small anyway. Undefined until known, so a huge original is never loaded meanwhile. */
export function useCardImageSrc(absolutePath: string | null, cardWidth: number): string | undefined {
  const needed = cardWidth * MAX_ZOOM * window.devicePixelRatio;
  const edge = THUMBNAIL_EDGES.find((candidate) => candidate >= needed);
  const [loaded, setLoaded] = useState<{ path: string; src: string } | null>(null);

  useEffect(() => {
    if (absolutePath === null) return;
    let isCurrent = true;
    const show = (file: string) => isCurrent && setLoaded({ path: absolutePath, src: convertFileSrc(file) });
    if (edge === undefined) {
      show(absolutePath);
    } else {
      invoke<string | null>('image_thumbnail', { path: absolutePath, shortEdge: edge })
        .then((thumbnail) => show(thumbnail ?? absolutePath))
        .catch((error: unknown) => {
          console.error(`[canvas] no thumbnail for ${absolutePath}:`, error);
          show(absolutePath);
        });
    }
    return () => {
      isCurrent = false;
    };
  }, [absolutePath, edge]);

  // While a resized card waits for its next size, it keeps showing the last one.
  return loaded?.path === absolutePath ? loaded?.src : undefined;
}
