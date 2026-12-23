import { Component, createRef, type ReactNode } from 'react';
import { WORKSPACE_PAN, cancelRunningPan, createGhost, sidewaysDirection } from './panTransition';

interface WorkspacePanProps {
  /** Workspace keys in order, which decides the side the new list comes from. */
  names: string[];
  current: string;
  /** Must render the element that pans as its first DOM node. */
  children: ReactNode;
}

/** Slides the old workspace's list out and the new one in, in step with the name in WorkspaceSwitcher.
 *  A class because only getSnapshotBeforeUpdate can copy the old list after React has decided to
 *  replace it but before it's gone, whatever caused the switch. */
export class WorkspacePan extends Component<WorkspacePanProps> {
  private hostRef = createRef<HTMLDivElement>();

  getSnapshotBeforeUpdate(previous: WorkspacePanProps): HTMLElement | null {
    if (previous.current === this.props.current) return null;
    const host = this.hostRef.current;
    const layer = host?.firstElementChild;
    if (!host || !(layer instanceof HTMLElement)) return null;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
    cancelRunningPan(layer, host);
    return createGhost(layer, host);
  }

  componentDidUpdate(previous: WorkspacePanProps, _state: unknown, ghost: HTMLElement | null) {
    const layer = this.hostRef.current?.firstElementChild;
    if (!ghost || !(layer instanceof HTMLElement)) return;
    const { names, current } = this.props;
    const offset = sidewaysDirection(names, previous.current, current, previous.names) * WORKSPACE_PAN.distancePx;
    const { durationMs: duration, easing } = WORKSPACE_PAN;

    const leaving = ghost.animate(
      [
        { transform: 'translateX(0)', opacity: 1 },
        { transform: `translateX(${-offset}px)`, opacity: 0 },
      ],
      { duration, easing, fill: 'forwards' },
    );
    leaving.onfinish = () => ghost.remove();
    leaving.oncancel = () => ghost.remove();
    layer.animate(
      [
        { transform: `translateX(${offset}px)`, opacity: 0 },
        { transform: 'translateX(0)', opacity: 1 },
      ],
      { duration, easing },
    );
  }

  render() {
    return (
      <div ref={this.hostRef} className="relative flex min-h-0 flex-1 flex-col">
        {this.props.children}
      </div>
    );
  }
}
