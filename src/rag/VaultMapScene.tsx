import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import { advance, useFrame, useThree } from '@react-three/fiber';
import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  Color,
  Float32BufferAttribute,
  Fog,
  Vector3,
  type LineBasicMaterial,
  type PerspectiveCamera,
  type PointsMaterial,
} from 'three';
import type { SearchHit } from './ragContext';
import type { MapSearch } from './ragMapStore';
import { TICK_MS } from './searchGrid';
import { MAP_RADIUS, type FreshChunks, type PlacedPoint } from './useVaultMapPoints';
import { queryPosition, revealedCount, type Vec3 } from './vectorMap';

// The map's own palette. Hex because WebGL can't read CSS variables.
const KIND_COLORS: Record<string, string> = { note: '#ffe66e', pdf: '#ff6a6a', canvas: '#69bdff', doc: '#af78ff' };
const FALLBACK_COLOR = '#c4c4c4';
const QUERY_COLOR = '#39ff14';
/** The query's lines: the same green, much lighter and less saturated. */
const LINE_COLOR = '#b5e8ab';
const HIT_COLOR = '#ffffff';
/** Dot sizes in CSS px (three.js applies the pixel ratio). Cloud dots are this size at the fitted distance and scale with depth;
 *  hits and the query stay the same size at any depth. */
const POINT_PX = 3;
const HIT_PX = 5;
const QUERY_PX = 7;
/** The glow behind the query dot, and how far a match's ping ring grows, as multiples of QUERY_PX. */
const HALO_SCALE = 3.5;
const PING_SCALE = 6;
const PING_MS = 700;
/** Newly indexed chunks send out one slower ring, from HIT_PX to this multiple of it. */
const FRESH_PING_MS = 1400;
const FRESH_PING_SCALE = 5;
const FRESH_COLOR = '#ffffff';
const CLOUD_OPACITY = 0.75;
/** The cloud dims to this while a search plays, so the query and its hits stand out. */
const CLOUD_DIM_OPACITY = 0.3;
const LINE_OPACITY = 0.5;
/** Searches before the latest one in this answer stay, dimmed. */
const EARLIER_OPACITY = 0.3;
export const FOV_DEG = 35;
const FIT_MARGIN = 1.1;
/** How much closer the camera moves while it holds on a search. */
const FOCUS_ZOOM = 1.8;
/** Radians per second around the vertical axis, and the camera's angle above the map. */
const ORBIT_SPEED = 0.12;
const ELEVATION = 0.25;
/** Fog: from just in front of the map's center to past its far side, in map radii from the camera's target. */
const FOG_START = -0.3;
const FOG_END = 1.3;
/** Rates for the exponential easing (per second): higher settles faster. */
const DOT_EASE = 4;
const CAMERA_EASE = 2;
const DIM_EASE = 4;
const BLINK_SPEED = 5;
/** Longest frame step eased over: after a pause the scene glides instead of jumping. */
const MAX_DELTA_S = 0.1;
const SPRITE_PX = 64;
/** Discards only the sprite's empty corners: a higher cutoff would hide dots faded below it. */
const ALPHA_CUTOFF = 0.05;

/** Fraction of the way to move this frame, for an ease at `rate` per second. */
const easeStep = (rate: number, delta: number) => 1 - Math.exp(-rate * Math.min(delta, MAX_DELTA_S));

/** A sprite for points, which three.js otherwise draws as squares. */
function sprite(draw: (context: CanvasRenderingContext2D, center: number) => void): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SPRITE_PX;
  const context = canvas.getContext('2d');
  if (context) draw(context, SPRITE_PX / 2);
  return new CanvasTexture(canvas);
}

const dotSprite = () =>
  sprite((context, center) => {
    context.fillStyle = '#ffffff';
    context.beginPath();
    context.arc(center, center, center - 2, 0, Math.PI * 2);
    context.fill();
  });

const glowSprite = () =>
  sprite((context, center) => {
    const gradient = context.createRadialGradient(center, center, 0, center, center, center);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.3, 'rgba(255,255,255,0.45)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, SPRITE_PX, SPRITE_PX);
  });

const ringSprite = () =>
  sprite((context, center) => {
    context.strokeStyle = '#ffffff';
    context.lineWidth = 3;
    context.beginPath();
    context.arc(center, center, center - 3, 0, Math.PI * 2);
    context.stroke();
  });

interface Sprites {
  dot: CanvasTexture;
  glow: CanvasTexture;
  ring: CanvasTexture;
}

function positionsGeometry(values: ArrayLike<number>): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(values, 3));
  return geometry;
}

function cloudGeometry(points: PlacedPoint[]): BufferGeometry {
  const color = new Color();
  const geometry = positionsGeometry(points.flatMap((point) => point.position));
  geometry.setAttribute(
    'color',
    new Float32BufferAttribute(points.flatMap((point) => color.set(KIND_COLORS[point.sourceKind] ?? FALLBACK_COLOR).toArray()), 3),
  );
  return geometry;
}

/** Disposes a geometry or texture when it's replaced or the scene unmounts. */
function useDisposed(resource: { dispose: () => void }) {
  useEffect(() => () => resource.dispose(), [resource]);
}

/** Camera distance at which the whole map fits the canvas. */
function fitDistance(aspect: number): number {
  const halfVertical = ((FOV_DEG / 2) * Math.PI) / 180;
  const halfHorizontal = Math.atan(Math.tan(halfVertical) * aspect);
  return (MAP_RADIUS * FIT_MARGIN) / Math.sin(Math.min(halfVertical, halfHorizontal));
}

interface PlacedHit {
  hit: SearchHit;
  rank: number;
  position: Vec3;
}

interface SearchMarksProps {
  search: MapSearch;
  positionById: Map<number, Vec3>;
  sprites: Sprites;
  isLatest: boolean;
  isReduced: boolean;
  /** Where the latest search's query dot is now: the camera follows it. */
  focusRef: MutableRefObject<Vec3 | null>;
}

/** One search: its hits light in rank order at the chat's pace, and the query dot drifts
 *  to the weighted center of the hits shown so far, with a line to each. The latest search's
 *  dot glows, and each hit sends a ring out from it as it lights. */
function SearchMarks({ search, positionById, sprites, isLatest, isReduced, focusRef }: SearchMarksProps) {
  const placed = useMemo(
    () =>
      search.trace.hits.flatMap((hit, rank): PlacedHit[] => {
        const position = positionById.get(hit.id);
        return position ? [{ hit, rank, position }] : [];
      }),
    [search, positionById],
  );
  const hitGeometry = useMemo(() => positionsGeometry(placed.flatMap((item) => item.position)), [placed]);
  const lineGeometry = useMemo(() => positionsGeometry(new Float32Array(placed.length * 6)), [placed]);
  const queryGeometry = useMemo(() => positionsGeometry(new Float32Array(3)), []);
  useDisposed(hitGeometry);
  useDisposed(lineGeometry);
  useDisposed(queryGeometry);

  const dotRef = useRef<Vec3 | null>(null);
  const queryMaterialRef = useRef<PointsMaterial>(null);
  const haloMaterialRef = useRef<PointsMaterial>(null);
  const hitMaterialRef = useRef<PointsMaterial>(null);
  const lineMaterialRef = useRef<LineBasicMaterial>(null);
  const ringMaterialRefs = useRef<(PointsMaterial | null)[]>([]);

  useFrame((state, delta) => {
    const elapsed = performance.now() - search.arrivedAt;
    const total = search.trace.hits.length;
    const revealed = isReduced ? total : revealedCount(elapsed, total, TICK_MS);
    const shown = placed.filter((item) => item.rank < revealed);
    const target = queryPosition(shown.map((item) => item.hit), positionById);
    hitGeometry.setDrawRange(0, shown.length);
    lineGeometry.setDrawRange(0, shown.length * 2);
    queryGeometry.setDrawRange(0, target ? 1 : 0);
    if (!target) return;

    // Starts on the first hit, then eases toward each new weighted center.
    const from = dotRef.current ?? target;
    const step = isReduced ? 1 : easeStep(DOT_EASE, delta);
    const dot: Vec3 = [from[0] + (target[0] - from[0]) * step, from[1] + (target[1] - from[1]) * step, from[2] + (target[2] - from[2]) * step];
    dotRef.current = dot;
    if (isLatest) focusRef.current = dot;

    const queryAttribute = queryGeometry.attributes.position;
    queryAttribute.setXYZ(0, ...dot);
    queryAttribute.needsUpdate = true;
    const lineAttribute = lineGeometry.attributes.position;
    shown.forEach((item, index) => {
      lineAttribute.setXYZ(index * 2, ...dot);
      lineAttribute.setXYZ(index * 2 + 1, ...item.position);
    });
    lineAttribute.needsUpdate = true;

    const fade = isLatest ? 1 : EARLIER_OPACITY;
    const isAnimated = isLatest && !isReduced;
    const blink = isAnimated ? 0.55 + 0.45 * Math.sin(state.clock.elapsedTime * BLINK_SPEED) : 1;
    if (queryMaterialRef.current) queryMaterialRef.current.opacity = fade * blink;
    if (haloMaterialRef.current) haloMaterialRef.current.opacity = isLatest ? blink : 0;
    if (hitMaterialRef.current) hitMaterialRef.current.opacity = fade;
    if (lineMaterialRef.current) lineMaterialRef.current.opacity = fade * LINE_OPACITY;

    // A ring per hit, from the moment it lights: grows from the dot and fades.
    placed.forEach((item, index) => {
      const material = ringMaterialRefs.current[index];
      if (!material) return;
      const progress = (elapsed - item.rank * TICK_MS) / PING_MS;
      const isPinging = isAnimated && progress >= 0 && progress < 1;
      material.visible = isPinging;
      if (!isPinging) return;
      material.size = QUERY_PX * (1 + (PING_SCALE - 1) * progress);
      material.opacity = 1 - progress;
    });
  });

  return (
    <>
      <lineSegments geometry={lineGeometry}>
        <lineBasicMaterial ref={lineMaterialRef} color={LINE_COLOR} transparent depthWrite={false} fog={false} />
      </lineSegments>
      <points geometry={hitGeometry}>
        <pointsMaterial
          ref={hitMaterialRef}
          color={HIT_COLOR}
          size={HIT_PX}
          sizeAttenuation={false}
          map={sprites.dot}
          alphaTest={ALPHA_CUTOFF}
          transparent
          fog={false}
        />
      </points>
      {placed.map((item, index) => (
        <points key={item.hit.id} geometry={queryGeometry} renderOrder={1}>
          <pointsMaterial
            ref={(material) => void (ringMaterialRefs.current[index] = material)}
            color={QUERY_COLOR}
            sizeAttenuation={false}
            map={sprites.ring}
            transparent
            depthTest={false}
            depthWrite={false}
            visible={false}
            fog={false}
          />
        </points>
      ))}
      <points geometry={queryGeometry} renderOrder={1}>
        <pointsMaterial
          ref={haloMaterialRef}
          color={QUERY_COLOR}
          size={QUERY_PX * HALO_SCALE}
          sizeAttenuation={false}
          map={sprites.glow}
          transparent
          blending={AdditiveBlending}
          depthTest={false}
          depthWrite={false}
          fog={false}
        />
      </points>
      <points geometry={queryGeometry} renderOrder={2}>
        <pointsMaterial
          ref={queryMaterialRef}
          color={QUERY_COLOR}
          size={QUERY_PX}
          sizeAttenuation={false}
          map={sprites.dot}
          alphaTest={ALPHA_CUTOFF}
          transparent
          depthTest={false}
          fog={false}
        />
      </points>
    </>
  );
}

/** One ring out from each chunk that just got a place on the map: indexing, seen live. */
function FreshPings({ fresh, sprites }: { fresh: FreshChunks; sprites: Sprites }) {
  const geometry = useMemo(() => positionsGeometry(fresh.positions.flat()), [fresh]);
  useDisposed(geometry);
  const materialRef = useRef<PointsMaterial>(null);

  useFrame(() => {
    const material = materialRef.current;
    if (!material) return;
    const progress = (performance.now() - fresh.at) / FRESH_PING_MS;
    material.visible = progress < 1;
    if (progress >= 1) return;
    material.size = HIT_PX * (1 + (FRESH_PING_SCALE - 1) * progress);
    material.opacity = 1 - progress;
  });

  return (
    <points geometry={geometry} renderOrder={1}>
      <pointsMaterial
        ref={materialRef}
        color={FRESH_COLOR}
        sizeAttenuation={false}
        map={sprites.ring}
        transparent
        depthWrite={false}
        fog={false}
      />
    </points>
  );
}

interface CameraRigProps {
  focusRef: MutableRefObject<Vec3 | null>;
  /** performance.now() until which the camera holds on the latest search. */
  focusUntil: number;
  isReduced: boolean;
  fog: Fog;
}

/** Orbits the map; during a search it glides to the query dot and moves in, then back out.
 *  The fog follows the camera, so the map's far side always fades. */
function CameraRig({ focusRef, focusUntil, isReduced, fog }: CameraRigProps) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera;
  const angleRef = useRef(0);
  /** 1 = fitted to the box, FOCUS_ZOOM = moved in on a search. Only this eases: the fit itself
   *  follows the box size at once, so a sidebar drag moves the cloud in real time. */
  const zoomRef = useRef(1);
  const lookAt = useRef(new Vector3());
  const goal = useRef(new Vector3());

  useFrame((state, delta) => {
    // From the store, not the hook: SyncResize draws inside the resize, before React re-renders.
    const fitted = fitDistance(state.size.width / Math.max(state.size.height, 1));
    const focus = performance.now() < focusUntil ? focusRef.current : null;
    goal.current.set(...(focus ?? [0, 0, 0]));
    const step = isReduced ? 1 : easeStep(CAMERA_EASE, delta);
    lookAt.current.lerp(goal.current, step);
    zoomRef.current += ((focus ? FOCUS_ZOOM : 1) - zoomRef.current) * step;
    if (!isReduced) angleRef.current += Math.min(delta, MAX_DELTA_S) * ORBIT_SPEED;

    const angle = angleRef.current;
    const distance = fitted / zoomRef.current;
    const flat = Math.cos(ELEVATION) * distance;
    camera.position.set(
      lookAt.current.x + Math.sin(angle) * flat,
      lookAt.current.y + Math.sin(ELEVATION) * distance,
      lookAt.current.z + Math.cos(angle) * flat,
    );
    camera.lookAt(lookAt.current);
    fog.near = distance + FOG_START * MAP_RADIUS;
    fog.far = distance + FOG_END * MAP_RADIUS;
  });
  return null;
}

/** Resizes and redraws inside the ResizeObserver callback, so the frame painted during a sidebar
 *  drag already has the new size. Through Canvas's own measuring (a React state update, then a
 *  render request) it lagged a frame or two behind the cursor. */
function SyncResize() {
  const get = useThree((state) => state.get);
  const canvas = useThree((state) => state.gl.domElement);
  useEffect(() => {
    const container = canvas.parentElement;
    if (!container) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      const state = get();
      if (width === state.size.width && height === state.size.height) return;
      state.setSize(width, height, state.size.top, state.size.left);
      advance(performance.now(), false, get());
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [canvas, get]);
  return null;
}

interface FrameDriverProps {
  isRunning: boolean;
  busyUntil: number;
  idleFrameMs: number;
}

/** Frames on demand: every frame while a search plays, a slower idle rate for the orbit,
 *  none while hidden. Stopped (reduced motion, hidden), it draws once per change. */
function FrameDriver({ isRunning, busyUntil, idleFrameMs }: FrameDriverProps) {
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    invalidate();
    if (!isRunning) return;
    let frame = 0;
    let last = 0;
    const loop = (now: number) => {
      if (now < busyUntil || now - last >= idleFrameMs) {
        last = now;
        invalidate();
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [isRunning, busyUntil, idleFrameMs, invalidate]);
  return null;
}

interface VaultMapSceneProps {
  points: PlacedPoint[];
  /** Chunks placed since the last refresh: they ping once. */
  fresh: FreshChunks | null;
  searches: MapSearch[];
  /** performance.now() until which the latest search animates and holds the camera. */
  busyUntil: number;
  isVisible: boolean;
  isReduced: boolean;
  idleFrameMs: number;
  /** The box's background (resolved `--color-bg`): far dots fade into it. */
  fogColor: string;
}

export function VaultMapScene({ points, fresh, searches, busyUntil, isVisible, isReduced, idleFrameMs, fogColor }: VaultMapSceneProps) {
  const scene = useThree((state) => state.scene);
  const size = useThree((state) => state.size);
  const cloud = useMemo(() => cloudGeometry(points), [points]);
  const sprites = useMemo<Sprites>(() => ({ dot: dotSprite(), glow: glowSprite(), ring: ringSprite() }), []);
  const [fog] = useState(() => new Fog(fogColor));
  const positionById = useMemo(() => new Map(points.map((point) => [point.id, point.position])), [points]);
  const focusRef = useRef<Vec3 | null>(null);
  const cloudMaterialRef = useRef<PointsMaterial>(null);
  useDisposed(cloud);
  useDisposed(sprites.dot);
  useDisposed(sprites.glow);
  useDisposed(sprites.ring);

  useEffect(() => {
    fog.color.set(fogColor);
    scene.fog = fog;
    return () => {
      scene.fog = null;
    };
  }, [scene, fog, fogColor]);
  useEffect(() => {
    if (searches.length === 0) focusRef.current = null;
  }, [searches.length]);

  // With perspective, a point's size is in world units: pick the one that's POINT_PX at the fitted distance.
  const cloudPointSize = (POINT_PX * fitDistance(size.width / Math.max(size.height, 1)) * 2) / Math.max(size.height, 1);

  useFrame((_, delta) => {
    const material = cloudMaterialRef.current;
    if (!material) return;
    const goal = performance.now() < busyUntil ? CLOUD_DIM_OPACITY : CLOUD_OPACITY;
    material.opacity += (goal - material.opacity) * (isReduced ? 1 : easeStep(DIM_EASE, delta));
  });

  return (
    <>
      <SyncResize />
      <CameraRig focusRef={focusRef} focusUntil={busyUntil} isReduced={isReduced} fog={fog} />
      {/* Full frame rate for a fresh ping too, but it doesn't dim the cloud or move the camera like a search. */}
      <FrameDriver
        isRunning={isVisible && !isReduced}
        busyUntil={Math.max(busyUntil, fresh ? fresh.at + FRESH_PING_MS : 0)}
        idleFrameMs={idleFrameMs}
      />
      <points geometry={cloud}>
        <pointsMaterial
          ref={cloudMaterialRef}
          size={cloudPointSize}
          vertexColors
          map={sprites.dot}
          alphaTest={ALPHA_CUTOFF}
          transparent
          opacity={CLOUD_OPACITY}
          // Translucent dots that also hide what's behind them flicker as the orbit reorders them.
          depthWrite={false}
        />
      </points>
      {fresh && !isReduced && <FreshPings key={fresh.at} fresh={fresh} sprites={sprites} />}
      {searches.map((search, index) => (
        <SearchMarks
          key={search.arrivedAt}
          search={search}
          positionById={positionById}
          sprites={sprites}
          isLatest={index === searches.length - 1}
          isReduced={isReduced}
          focusRef={focusRef}
        />
      ))}
    </>
  );
}
