import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { convertFileSrc } from '@tauri-apps/api/core';

const EASE_OUT = [0.22, 1, 0.36, 1] as const;
const ENTER_SECONDS = 0.22;
const EXIT_SECONDS = 0.16;
/** The image is scaled, up or down, to fit this box with its own ratio. */
const MAX_WIDTH_PX = 720;
const MAX_HEIGHT_PX = 560;
const MAX_WIDTH_VIEWPORT = 0.8;
const MAX_HEIGHT_VIEWPORT = 0.7;

/** Largest size with the image's ratio that fits the box (and the window). */
export function fitSize(naturalWidth: number, naturalHeight: number, viewWidth: number, viewHeight: number) {
  const maxWidth = Math.min(MAX_WIDTH_PX, viewWidth * MAX_WIDTH_VIEWPORT);
  const maxHeight = Math.min(MAX_HEIGHT_PX, viewHeight * MAX_HEIGHT_VIEWPORT);
  const scale = Math.min(maxWidth / naturalWidth, maxHeight / naturalHeight);
  return { width: Math.round(naturalWidth * scale), height: Math.round(naturalHeight * scale) };
}

interface ChatImagePreviewProps {
  path: string;
  /** The clicked thumbnail: the panel zooms out of it and back into it. */
  origin: DOMRect;
  onClose: () => void;
}

/** Quick Look–style floating preview of one pasted image. Esc or × closes it. */
export function ChatImagePreview({ path, origin, onClose }: ChatImagePreviewProps) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Offset from the viewport center to the thumbnail's center: where the zoom starts and ends.
  const fromThumb = {
    opacity: 0,
    scale: 0.15,
    x: origin.left + origin.width / 2 - window.innerWidth / 2,
    y: origin.top + origin.height / 2 - window.innerHeight / 2,
  };
  const name = path.split('/').pop() ?? 'image';

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center">
      <motion.div
        initial={fromThumb}
        animate={{ opacity: 1, scale: 1, x: 0, y: 0, transition: { duration: ENTER_SECONDS, ease: EASE_OUT } }}
        exit={{ ...fromThumb, transition: { duration: EXIT_SECONDS, ease: EASE_OUT } }}
        className="pointer-events-auto flex flex-col overflow-hidden rounded-chat border border-white/20 bg-bg shadow-2xl"
      >
        <div className="flex items-center gap-2 px-2 py-1 text-fg-muted" style={{ fontSize: 'var(--font-size-xs)' }}>
          <button type="button" aria-label="Close preview" onClick={onClose} className="hover:text-fg-prominent">
            ×
          </button>
          <span className="min-w-0 flex-1 truncate text-center">{name}</span>
        </div>
        <img
          src={convertFileSrc(path)}
          alt={name}
          draggable={false}
          className="block object-contain"
          onLoad={(event) => {
            const { naturalWidth, naturalHeight } = event.currentTarget;
            if (naturalWidth > 0 && naturalHeight > 0) {
              setSize(fitSize(naturalWidth, naturalHeight, window.innerWidth, window.innerHeight));
            }
          }}
          // Hidden until measured, so it never flashes at its raw size.
          style={size ?? { width: 0, height: 0 }}
        />
      </motion.div>
    </div>,
    document.body,
  );
}
