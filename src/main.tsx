import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./design/global.css";
import "./editor/extensions/codeHighlight.css";
import "katex/dist/katex.min.css";

import { trackWindowResize } from "./layout/liveResize";
import { runSplash } from "./splash/runSplash";
import { playSplashSound } from "./splash/splashSound";
import { CELL_TIMING } from "./splash/splashTimeline";

const SPLASH_HOLD_MS = 350; // let the finished logo sit a beat before the app fades in
const SPLASH_REMOVE_DELAY_MS = 600;

function dismissSplash(): void {
  const splash = document.getElementById("splash-screen");
  if (!splash) return;
  splash.style.opacity = "0";
  document.getElementById("root")?.classList.add("app-enter");
  setTimeout(() => splash.remove(), SPLASH_REMOVE_DELAY_MS);
}

trackWindowResize();

void playSplashSound();
void runSplash().then(() => setTimeout(dismissSplash, SPLASH_HOLD_MS));

// The cell morph is JS-driven and stutters if the app mounts (and opens the vault) under it.
// From `settle` on, the splash is CSS-only beats the compositor keeps smooth, so start the app then.
setTimeout(() => {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}, window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : CELL_TIMING.settle);
