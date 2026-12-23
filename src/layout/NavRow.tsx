import type { ReactNode, Ref } from 'react';
import { CountBadge } from '../ui/CountBadge';
import { useHoverTooltip } from '../ui/HoverTooltip';

interface NavRowProps {
  label: string;
  isActive: boolean;
  onClick: () => void;
  /** A count shown in a small square at the tile's top-right corner. */
  count?: number;
  /** For tiles that anchor a popup to themselves. */
  buttonRef?: Ref<HTMLButtonElement>;
  /** CSS color for the thick border shown while active (match the icon). */
  accentColor?: string;
  /** Left-align the content (wide bars with an icon and a name). */
  isStartAligned?: boolean;
  children: ReactNode;
}

export function NavRow({ label, isActive, onClick, count, buttonRef, accentColor, isStartAligned = false, children }: NavRowProps) {
  const { hoverProps, hide, tooltip } = useHoverTooltip(label);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={buttonRef ? isActive : undefined}
        onClick={() => {
          hide();
          onClick();
        }}
        {...hoverProps}
        aria-label={label}
        style={
          isActive && accentColor
            ? { borderColor: accentColor, backgroundColor: `color-mix(in srgb, ${accentColor} 18%, var(--color-packet-bg))` }
            : undefined
        }
        className={`relative flex h-11 items-center ${isStartAligned ? 'w-full justify-start px-3' : 'justify-center'} overflow-hidden rounded-[7px] border-border-subtle transition-colors duration-panel ease-panel hover:bg-bg-packet-active hover:text-fg-prominent ${
          isActive ? `bg-bg-packet-active text-fg-prominent ${accentColor ? 'border-2' : 'border'}` : 'border bg-border-subtle [[data-theme=light]_&]:bg-bg-packet-card text-fg-muted [&>svg]:opacity-75 hover:[&>svg]:opacity-100'
        } [&>svg]:transition-opacity`}
      >
        {children}
        {count !== undefined && <CountBadge count={count} size="sm" className="absolute right-0 top-0" />}
      </button>
      {tooltip}
    </>
  );
}
