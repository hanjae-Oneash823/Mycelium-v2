// Drives the launch splash markup in index.html: paints the cell frames into the SVG
// each animation frame and flips `stage-*` classes so CSS runs the logo/text intros.
import { getVersion } from "@tauri-apps/api/app";
import { CELL_TIMING, CORNER_R, STAGE_NAMES, cellFrameAt, stageAt, type CellFrame, type Stage } from "./splashTimeline";

interface CellElements {
  readonly group: SVGGElement;
  readonly rect: SVGRectElement;
  readonly paths: readonly SVGPathElement[];
}

function findCellElements(root: HTMLElement): CellElements | null {
  const group = root.querySelector<SVGGElement>("#splash-cells-group");
  const rect = root.querySelector<SVGRectElement>("#splash-cells-rect");
  const paths = Array.from(root.querySelectorAll<SVGPathElement>(".splash-cell"));
  return group && rect && paths.length === 4 ? { group, rect, paths } : null;
}

function paintCells({ group, rect, paths }: CellElements, frame: CellFrame): void {
  paths.forEach((el, i) => el.setAttribute("d", frame.paths[i]));
  const s = frame.rect;
  rect.setAttribute("x", String(-s / 2));
  rect.setAttribute("y", String(-s / 2));
  rect.setAttribute("width", String(s));
  rect.setAttribute("height", String(s));
  rect.setAttribute("rx", String(Math.min(CORNER_R, s / 2)));
  group.setAttribute(
    "transform",
    `rotate(${frame.drift.toFixed(2)}) scale(${frame.sx.toFixed(4)} ${frame.sy.toFixed(4)})`,
  );
}

function applyStage(root: HTMLElement, stage: Stage): void {
  const reached = STAGE_NAMES.slice(0, STAGE_NAMES.indexOf(stage) + 1);
  root.classList.add(...reached.map((name) => `stage-${name}`));
  root.classList.toggle("is-blinking", stage === "blink");
}

async function showVersion(root: HTMLElement): Promise<void> {
  const el = root.querySelector<HTMLElement>("#splash-version");
  if (!el) return;
  try {
    el.textContent = `v${await getVersion()}`;
  } catch (error: unknown) {
    // Outside Tauri (plain browser dev) there is no app version; leave the line empty.
    console.warn("[splash] couldn't read app version", error);
  }
}

/** Plays the splash; resolves when its last intro beat has finished. */
export function runSplash(): Promise<void> {
  const root = document.getElementById("splash-screen");
  if (!root) return Promise.resolve();
  void showVersion(root);

  const cells = findCellElements(root);
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!cells || reduceMotion) {
    applyStage(root, "done");
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const t0 = performance.now();
    let lastStage: Stage | null = null;
    const loop = (now: number) => {
      const t = now - t0;
      paintCells(cells, cellFrameAt(t));
      const stage = stageAt(t);
      if (stage !== lastStage) {
        applyStage(root, stage);
        lastStage = stage;
      }
      if (t < CELL_TIMING.end) requestAnimationFrame(loop);
      else resolve();
    };
    paintCells(cells, cellFrameAt(0));
    requestAnimationFrame(loop);
  });
}
