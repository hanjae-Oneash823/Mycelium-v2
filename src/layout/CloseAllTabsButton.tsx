import { useState } from 'react';
import { Broom } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import { useHoverTooltip } from '../ui/HoverTooltip';

interface CloseAllTabsButtonProps {
  isDisabled: boolean;
  onConfirm: () => void;
  /** Tooltip and aria label; the agents past list reuses the button for "delete past chats". */
  label?: string;
}

/** Header button for the Tabs packet. Two-step: the first click swaps the
 *  icon for an inline "u sure?", the second click closes everything.
 *  Moving the pointer away disarms it. */
export function CloseAllTabsButton({ isDisabled, onConfirm, label = 'close all tabs' }: CloseAllTabsButtonProps) {
  const [isArmed, setIsArmed] = useState(false);
  const { hoverProps, hide, tooltip } = useHoverTooltip(label);

  return (
    <>
      <button
        type="button"
        aria-label={label}
        disabled={isDisabled}
        onClick={() => {
          hide();
          if (!isArmed) {
            setIsArmed(true);
            return;
          }
          setIsArmed(false);
          onConfirm();
        }}
        {...hoverProps}
        onMouseLeave={() => {
          setIsArmed(false);
          hoverProps.onMouseLeave?.();
        }}
        className={`flex h-6 items-center justify-center rounded-row text-fg-faint transition-colors duration-panel ease-panel disabled:cursor-default disabled:opacity-30 enabled:hover:text-accent-link-broken ${
          isArmed ? 'px-1.5 text-accent-link-broken' : 'w-6'
        }`}
        style={{ fontSize: 'var(--font-size-sm)' }}
      >
        {isArmed ? 'u sure?' : <Broom size={ICON_SIZE.md} />}
      </button>
      {tooltip}
    </>
  );
}
