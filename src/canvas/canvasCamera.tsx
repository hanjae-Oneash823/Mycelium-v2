import type { ComponentProps, ReactNode, Ref } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';
import { Minimap } from './Minimap';
import type { ViewportSize, ViewState } from './viewTransforms';

/** A board's pan and zoom, kept outside CanvasView's state so that panning re-renders only the
 *  two components below, not the whole board. */
export type CanvasCamera = StoreApi<ViewState>;

export function createCamera(initial: ViewState | undefined): CanvasCamera {
  return createStore<ViewState>(() => initial ?? { zoom: 1, pan: { x: 0, y: 0 } });
}

/** The layer holding every card and arrow, moved and scaled by the camera. */
export function CameraLayer({ camera, ref, children }: { camera: CanvasCamera; ref: Ref<HTMLDivElement>; children: ReactNode }) {
  const { pan, zoom } = useStore(camera);
  return (
    <div
      ref={ref}
      className="absolute left-0 top-0"
      // Own compositing layer: without it WKWebView repaints the moved layer
      // with stale dirty rects and leaves 1px border streaks while panning.
      style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transformOrigin: '0 0', willChange: 'transform' }}
    >
      {children}
    </div>
  );
}

type CameraMinimapProps = Omit<ComponentProps<typeof Minimap>, 'viewRect'> & { camera: CanvasCamera; boardSize: ViewportSize };

export function CameraMinimap({ camera, boardSize, ...props }: CameraMinimapProps) {
  const { pan, zoom } = useStore(camera);
  return <Minimap {...props} viewRect={{ x: -pan.x / zoom, y: -pan.y / zoom, w: boardSize.w / zoom, h: boardSize.h / zoom }} />;
}
