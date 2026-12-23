import type { ReactNode } from 'react';

interface ToolbarShellProps {
  /** Names the group for screen readers. */
  label: string;
  children: ReactNode;
}

/** One group of buttons within the canvas's top tool strip. */
export function ToolbarShell({ label, children }: ToolbarShellProps) {
  return (
    <div role="group" aria-label={label} className="flex shrink-0 items-center gap-0.5">
      {children}
    </div>
  );
}
