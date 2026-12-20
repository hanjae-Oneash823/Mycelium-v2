// Pure timeline for the launch splash: cells divide (1 → 2 → 4), fuse into the
// rounded logo square, then the logo, title and version make their entrances.
// No DOM here, so every frame is a deterministic function of elapsed ms.

/** Cell-stage timings (ms). */
export const CELL_TIMING = { fuseStart: 1700, settle: 2090, end: 3420 } as const;

/** Intro beats after the cells become the square, in time order. */
export const STAGES = [
  ["cells", 0],
  ["logo", 2330], // teal square swaps in; silhouette not shown yet
  ["rise", 2370], // cyphel fades in on the square
  ["title", 2500], // "Mycelium" fades in softly, lightly staggered
  ["eyes", 2740], // eyes open once it has landed
  ["version", 2920], // version fades in softly
  ["blink", 3260],
  ["done", 3370],
] as const;

export type Stage = (typeof STAGES)[number][0];

export const STAGE_NAMES: readonly Stage[] = STAGES.map(([name]) => name);

/** Waypoint: [ms, x, y, radius], in a 400×400 viewBox centred on the logo. */
type Waypoint = readonly [number, number, number, number];
/** Membrane harmonic: [k, amplitude, phase, speed]. */
type Harmonic = readonly [number, number, number, number];

// Each segment is one eased beat; cells 0/1 share a path until the second split,
// as do 2/3, and the right pair splits 50ms later.
const SWELL: readonly Waypoint[] = [
  [0, 0, 0, 3],
  [260, 1, -1, 49],
  [620, 0, 0, 45],
];
const PATHS: readonly (readonly Waypoint[])[] = [
  [...SWELL, [1160, -42, -11, 37], [1700, -49, -44, 30], [2000, -41, -41, 34]],
  [...SWELL, [1160, -42, -11, 37], [1730, -36, 38, 31], [2030, -41, 41, 34]],
  [...SWELL, [1210, 45, 12, 39], [1760, 47, -36, 31], [2060, 41, -41, 34]],
  [...SWELL, [1210, 45, 12, 39], [1790, 39, 48, 31], [2090, 41, 41, 34]],
];
const MEMBRANE: readonly (readonly Harmonic[])[] = [
  [[2, 0.05, 0.3, 0.004], [3, 0.035, 1.9, -0.006], [5, 0.018, 4.1, 0.009]],
  [[2, 0.045, 2.2, -0.005], [3, 0.04, 0.7, 0.005], [5, 0.02, 3.0, -0.008]],
  [[2, 0.055, 4.0, 0.0045], [3, 0.03, 2.6, -0.007], [5, 0.016, 0.9, 0.01]],
  [[2, 0.05, 1.1, -0.004], [3, 0.038, 5.2, 0.006], [5, 0.02, 2.4, -0.009]],
];

const POINTS = 36;
const STRETCH = 2.2; // elongation per px/ms of speed
const MAX_STRETCH = 0.28;
const SQUARE_SIZE = 150;
export const CORNER_R = 34; // = logo corner radius
const DRIFT_DEG = 9;
const EASE: readonly [number, number, number, number] = [0.55, 0, 0.15, 1];
const BEZIER_ITERATIONS = 24;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const seg = (t: number, a: number, b: number): number => clamp01((t - a) / (b - a));
const inOut = (p: number): number =>
  p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
const outBack = (p: number, c: number): number =>
  1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2);

/** cubic-bezier(0.55, 0, 0.15, 1): gentle start, burst, long soft glide. */
export function bezierEase(x: number): number {
  const [x1, y1, x2, y2] = EASE;
  const bx = (u: number) => 3 * x1 * u * (1 - u) ** 2 + 3 * x2 * u * u * (1 - u) + u ** 3;
  const by = (u: number) => 3 * y1 * u * (1 - u) ** 2 + 3 * y2 * u * u * (1 - u) + u ** 3;
  let lo = 0;
  let hi = 1;
  let u = x;
  for (let i = 0; i < BEZIER_ITERATIONS; i++) {
    u = (lo + hi) / 2;
    if (bx(u) < x) lo = u;
    else hi = u;
  }
  return by(u);
}

/** Value of waypoint column `j` at time t, eased between consecutive waypoints. */
export function along(keys: readonly Waypoint[], t: number, j: 1 | 2 | 3): number {
  const last = keys[keys.length - 1];
  if (t <= keys[0][0]) return keys[0][j];
  if (t >= last[0]) return last[j];
  const i = keys.findIndex((_, idx) => idx < keys.length - 1 && t <= keys[idx + 1][0]);
  const s = bezierEase((t - keys[i][0]) / (keys[i + 1][0] - keys[i][0]));
  return keys[i][j] + (keys[i + 1][j] - keys[i][j]) * s;
}

function membranePoints(
  keys: readonly Waypoint[],
  harmonics: readonly Harmonic[],
  t: number,
  life: number,
): [number, number][] {
  const x = along(keys, t, 1);
  const y = along(keys, t, 2);
  const r = Math.max(0.1, along(keys, t, 3));
  const vx = (along(keys, t + 16, 1) - x) / 16;
  const vy = (along(keys, t + 16, 2) - y) / 16;
  const speed = Math.hypot(vx, vy);
  const e = Math.min(MAX_STRETCH, speed * STRETCH) * life;
  const ux = speed > 1e-4 ? vx / speed : 1;
  const uy = speed > 1e-4 ? vy / speed : 0;
  return Array.from({ length: POINTS }, (_, k) => {
    const th = (k / POINTS) * Math.PI * 2;
    const m = harmonics.reduce((acc, [n, a, ph, w]) => acc + life * a * Math.sin(n * th + ph + w * t), 1);
    const dx = Math.cos(th) * r * m;
    const dy = Math.sin(th) * r * m;
    const par = (dx * ux + dy * uy) * (1 + e);
    const perp = (-dx * uy + dy * ux) / Math.sqrt(1 + e);
    return [x + par * ux - perp * uy, y + par * uy + perp * ux];
  });
}

/** Closed Catmull-Rom path through the points, as SVG path data. */
function smoothClosedPath(pts: readonly [number, number][]): string {
  const n = pts.length;
  const f = (v: number) => v.toFixed(2);
  const curves = pts.map((p1, i) => {
    const p0 = pts[(i - 1 + n) % n];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    return `C${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  });
  return `M${f(pts[0][0])} ${f(pts[0][1])}${curves.join("")}Z`;
}

export interface CellFrame {
  /** SVG path data for each of the four cells. */
  readonly paths: readonly string[];
  /** Side of the growing square, in viewBox units. */
  readonly rect: number;
  /** Cluster rotation in degrees. */
  readonly drift: number;
  readonly sx: number;
  readonly sy: number;
}

export function cellFrameAt(t: number): CellFrame {
  const { fuseStart, settle } = CELL_TIMING;
  const life = 1 - inOut(seg(t, fuseStart + 50, settle + 90)); // membranes calm as the square forms
  const paths = PATHS.map((keys, i) => smoothClosedPath(membranePoints(keys, MEMBRANE[i], t, life)));
  const rect = SQUARE_SIZE * Math.max(0, outBack(seg(t, fuseStart + 60, settle), 1.1));
  const drift = DRIFT_DEG * (1 - inOut(seg(t, 0, settle)));
  const landAt = settle - 70;
  const k = Math.max(0, t - landAt); // damped spring as it lands
  const landed = t > landAt;
  const sx = landed ? 1 + 0.045 * Math.exp(-k / 140) * Math.sin(k / 52) : 1;
  const sy = landed ? 1 - 0.03 * Math.exp(-k / 140) * Math.sin(k / 52 + 1.3) : 1;
  return { paths, rect, drift, sx, sy };
}

export function stageAt(t: number): Stage {
  return STAGES.reduce<Stage>((current, [name, at]) => (t >= at ? name : current), "cells");
}
