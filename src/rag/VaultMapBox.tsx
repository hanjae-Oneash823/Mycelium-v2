import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Canvas } from '@react-three/fiber';
import { motion, useReducedMotion } from 'framer-motion';
import { useSettingsStore } from '../app/settings/settingsStore';
import { switchVaultSearch } from './ragIndex';
import { useRagMapStore, type MapSearch } from './ragMapStore';
import { RagStatusLine } from './RagStatusLine';
import { TICK_MS } from './searchGrid';
import { MAP_RADIUS, useVaultMapPoints } from './useVaultMapPoints';
import { FOV_DEG, VaultMapScene } from './VaultMapScene';
import { describeSearch } from './vectorMap';

/** How long the camera stays on a search after its last hit lights. */
const HOLD_MS = 4000;
// ponytail: fixed idle frame rate; tie it to battery state if the orbit still costs too much.
const IDLE_FRAME_MS = 1000 / 30;
// CameraRig (VaultMapScene.tsx) places it every frame.
const CAMERA = { fov: FOV_DEG, near: 1, far: MAP_RADIUS * 20 };
/** react-use-measure feeds its ResizeObserver through the 50 ms scroll debounce; off, so it never
 *  fights SyncResize (VaultMapScene.tsx), which does the real-time resizing. */
const CANVAS_RESIZE = { scroll: false, debounce: 0 };
/** The cloud fading in and out with the [vault] toggle. */
const FADE = { duration: 0.4, ease: 'easeOut' } as const;
const CAPTION_STYLE = { fontSize: 'var(--font-size-xs)' };

/** True while the element is on screen and the window isn't hidden. */
function useIsOnScreen(ref: RefObject<HTMLElement | null>): boolean {
  const [isIntersecting, setIsIntersecting] = useState(false);
  const [isPageVisible, setIsPageVisible] = useState(() => !document.hidden);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => setIsIntersecting(entry.isIntersecting));
    observer.observe(element);
    const onVisibility = () => setIsPageVisible(!document.hidden);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [ref]);
  return isIntersecting && isPageVisible;
}

/** The resolved `--color-bg`, re-read when the theme changes (settingsStore sets `data-theme`). */
function useBackgroundColor(ref: RefObject<HTMLElement | null>): string {
  const [color, setColor] = useState('#000000');
  useEffect(() => {
    const read = () => {
      const element = ref.current ?? document.documentElement;
      setColor(getComputedStyle(element).getPropertyValue('--color-bg').trim() || '#000000');
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, [ref]);
  return color;
}

interface VaultMapBoxProps {
  vaultRoot: string | null;
  /** Size and margins. */
  className?: string;
  /** Shown instead of the agent's searches. */
  searches?: MapSearch[];
}

/** The vault as an orbiting cloud of chunk dots. Each agent `vault_search` lights its
 *  hits at the chat's pace, and the question's dot drifts to their weighted center.
 *  Only for watching: no clicks, no labels. */
export function VaultMapBox({ vaultRoot, className = 'mx-2 mb-2 h-52', searches: ownSearches }: VaultMapBoxProps) {
  const isRagEnabled = useSettingsStore((state) => state.isRagEnabled);
  const [toggleError, setToggleError] = useState<string | null>(null);

  function toggleRag() {
    setToggleError(null);
    switchVaultSearch(!isRagEnabled, vaultRoot).catch((reason: unknown) => setToggleError(`Couldn't switch vault search: ${String(reason)}`));
  }
  const agentSearches = useRagMapStore((state) => state.searches);
  const searches = ownSearches ?? agentSearches;
  const latestSearch = searches[searches.length - 1];
  const { points, fresh, error } = useVaultMapPoints(vaultRoot, isRagEnabled);
  const isReduced = useReducedMotion() ?? false;
  const boxRef = useRef<HTMLElement>(null);
  const isOnScreen = useIsOnScreen(boxRef);
  const backgroundColor = useBackgroundColor(boxRef);

  const busyUntil = useMemo(() => {
    const latest = searches[searches.length - 1];
    return latest ? latest.arrivedAt + latest.trace.hits.length * TICK_MS + HOLD_MS : 0;
  }, [searches]);

  const caption = toggleError ?? (!isRagEnabled
    ? 'vault search off'
    : error ?? (points === null ? 'loading…' : points.length === 0 ? 'nothing indexed yet' : null));

  return (
    <section
      ref={boxRef}
      aria-label="Vault search map"
      className={`relative shrink-0 overflow-hidden rounded-[var(--radius-chat)] border border-border-subtle ${className}`}
    >
      {/* Kept mounted while off (points stay loaded), so turning vault search off fades the cloud out instead of cutting it. */}
      {points && points.length > 0 && (
        <motion.div
          className="absolute inset-0"
          initial={{ opacity: 0 }}
          animate={{ opacity: isRagEnabled ? 1 : 0 }}
          transition={isReduced ? { duration: 0 } : FADE}
        >
          <Canvas frameloop="demand" camera={CAMERA} resize={CANVAS_RESIZE} style={{ pointerEvents: 'none' }}>
            <VaultMapScene
              points={points}
              fresh={fresh}
              searches={searches}
              busyUntil={busyUntil}
              isVisible={isOnScreen && isRagEnabled}
              isReduced={isReduced}
              idleFrameMs={IDLE_FRAME_MS}
              fogColor={backgroundColor}
            />
          </Canvas>
        </motion.div>
      )}
      <div className="absolute inset-x-0 top-0 z-10 flex min-w-0 gap-2 px-2 py-1 text-fg-faint" style={CAPTION_STYLE}>
        <button
          type="button"
          onClick={toggleRag}
          aria-pressed={isRagEnabled}
          title={isRagEnabled ? 'Vault search on: relevant notes are sent with each message' : 'Vault search off: plain chat'}
          className={`shrink-0 hover:text-fg-prominent ${isRagEnabled ? 'text-fg-muted' : 'line-through opacity-60'}`}
        >
          [vault]
        </button>
        <span aria-live="polite" className="min-w-0 flex-1 truncate text-right" title={latestSearch?.trace.query}>
          {isRagEnabled && latestSearch ? describeSearch(latestSearch.trace) : ''}
        </span>
      </div>
      {isRagEnabled && vaultRoot && (
        <div className="absolute inset-x-0 bottom-0 z-10 flex justify-end px-2 py-1 text-fg-faint" style={CAPTION_STYLE}>
          <RagStatusLine vaultRoot={vaultRoot} />
        </div>
      )}
      {caption && (
        <div className="flex h-full items-center justify-center px-2 text-center text-fg-faint" style={CAPTION_STYLE}>
          {caption}
        </div>
      )}
    </section>
  );
}
