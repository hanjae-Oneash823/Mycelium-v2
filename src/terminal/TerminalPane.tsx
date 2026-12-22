import { SidebarPacket } from '../layout/SidebarPacket';
import { TerminalPanel } from './TerminalPanel';
import { TerminalPresetBar } from './TerminalPresetBar';
import { SHELL_SESSION_ID, useTerminalStatus } from './terminalLaunch';
import { useTerminalAppearance } from './terminalAppearance';
import { FONT_SIZE_OPTIONS } from './terminalPanelConstants';
import { TERMINAL_THEMES } from './terminalThemes';

interface TerminalPaneProps {
  vaultRoot?: string;
  /** The terminal layer is the one showing — status polling only runs then. */
  isActive: boolean;
}

/** The terminal as a right-panel layer: a sidebar packet with the font-size
 *  choice in its header and the xterm host filling the rest. The caller keeps
 *  this mounted (just hidden) while another layer is showing — see
 *  `TerminalPanel` for why it must never unmount. */
export function TerminalPane({ vaultRoot, isActive }: TerminalPaneProps) {
  const status = useTerminalStatus(isActive);
  const { fontSize, themeId, setFontSize, setThemeId } = useTerminalAppearance();

  return (
    <SidebarPacket
      title="Terminal"
      isFill
      actions={
        <div className="flex items-center gap-2.5 pr-1">
          <div className="flex items-center gap-1.5">
            {TERMINAL_THEMES.map((theme) => (
              <button
                key={theme.id}
                type="button"
                title={theme.label}
                aria-label={`${theme.label} theme`}
                onClick={() => setThemeId(theme.id)}
                className={`h-2.5 w-2.5 rounded-full transition-transform duration-panel ease-panel hover:scale-125 ${
                  theme.id === themeId ? 'outline outline-1 outline-offset-2 outline-fg-prominent' : ''
                }`}
                style={{ background: theme.swatch }}
              />
            ))}
          </div>
          <div className="flex items-center gap-1">
          {FONT_SIZE_OPTIONS.map((option) => (
            <button
              key={option}
              type="button"
              title={`${option}pt`}
              onClick={() => setFontSize(option)}
              className={`transition-colors duration-panel ease-panel ${
                option === fontSize ? 'text-fg-prominent' : 'text-fg-faint hover:text-fg-muted'
              }`}
              style={{ fontSize: 'var(--font-size-xs)' }}
            >
              [{option}]
            </button>
          ))}
          </div>
        </div>
      }
    >
      <TerminalPresetBar status={status} />
      <TerminalPanel sessionId={SHELL_SESSION_ID} vaultRoot={vaultRoot} fontSize={fontSize} themeId={themeId} />
    </SidebarPacket>
  );
}
