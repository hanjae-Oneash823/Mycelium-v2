import { useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { convertFileSrc } from '@tauri-apps/api/core';
import { ChatImagePreview } from './ChatImagePreview';

const THUMB_PX = 56;

interface ChatImageThumbsProps {
  paths: string[];
  /** Set in the composer: each thumbnail gets a remove button. */
  onRemove?: (index: number) => void;
}

/** Pasted images in a chat message, as small thumbnails. */
export function ChatImageThumbs({ paths, onRemove }: ChatImageThumbsProps) {
  const [open, setOpen] = useState<{ index: number; origin: DOMRect } | null>(null);
  if (paths.length === 0) return null;
  const openPath = open ? paths[open.index] : undefined;
  return (
    <div className="flex flex-wrap gap-1.5">
      <AnimatePresence>
        {open && openPath && (
          <ChatImagePreview key={openPath} path={openPath} origin={open.origin} onClose={() => setOpen(null)} />
        )}
      </AnimatePresence>
      {paths.map((path, index) => (
        <span key={`${path}-${index}`} className="group relative block">
          <img
            src={convertFileSrc(path)}
            alt={path.split('/').pop() ?? 'pasted image'}
            title={path}
            onClick={(event) => {
              const origin = event.currentTarget.getBoundingClientRect();
              setOpen((current) => (current?.index === index ? null : { index, origin }));
            }}
            className="block cursor-zoom-in rounded-chat border border-white/60 object-cover"
            style={{ width: THUMB_PX, height: THUMB_PX }}
          />
          {onRemove && (
            <button
              type="button"
              aria-label="Remove image"
              onClick={() => {
                setOpen(null);
                onRemove(index);
              }}
              className="absolute -right-1 -top-1 hidden h-4 w-4 items-center justify-center rounded-full bg-bg text-fg-muted leading-none hover:text-accent-link-broken group-hover:flex"
              style={{ fontSize: 'var(--font-size-xs)' }}
            >
              ×
            </button>
          )}
        </span>
      ))}
    </div>
  );
}
