import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MagnifyingGlass } from '@phosphor-icons/react';
import { ICON_SIZE } from '../../design/icons';
import { BrandGlyph } from '../../layout/BrandGlyph';
import { liveWidth } from '../../layout/liveResize';
import { ResizeHandle } from '../../layout/ResizeHandle';
import { useWidthValue } from '../../layout/useElementWidth';
import { useSmoothWheelScroll } from '../../layout/useSmoothWheelScroll';
import { AgentsSection } from './AgentsSection';
import { AboutSection, AppearanceSection, TerminalSection } from './BasicSections';
import { DataSection } from './DataSection';
import { NotePreview } from './NotePreview';
import { NotesSection } from './NotesSection';
import { SettingsSearch } from './SettingRow';
import { SETTINGS_SECTIONS, useSettingsView, type SettingsSectionId } from './settingsViewStore';
import { ShortcutsSection } from './ShortcutsSection';
import { VaultSection } from './VaultSection';
import './settings.css';

/** Below this pane width the section list moves from the side to the top. */
const NARROW_PX = 640;

const NAV_WIDTH_VAR = '--width-settings-nav';
const NAV_WIDTH_KEY = 'auxin.settingsNavWidth';
const NAV_MIN_PX = 160;
const NAV_MAX_PX = 320;

// Restore the dragged width once at load; the CSS var is the live value.
const savedNavWidth = Number(localStorage.getItem(NAV_WIDTH_KEY));
if (savedNavWidth >= NAV_MIN_PX && savedNavWidth <= NAV_MAX_PX) {
  document.documentElement.style.setProperty(NAV_WIDTH_VAR, `${savedNavWidth}px`);
}

interface SettingsPageProps {
  vaultRoot: string;
  noteCount: number;
  /** Opens a vault-relative file. */
  onOpenFile: (path: string) => void;
}

/** Esc closes the page, unless a dialog is open or a field already used it. */
function useCloseOnEscape(): void {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.isComposing || document.querySelector('[role="alertdialog"]')) return;
      useSettingsView.getState().close();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
}

/** Gives focus back to where it was (usually the note's cursor) when the page goes away. */
function useRestoreFocus(): void {
  const [previous] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      // Something else took focus meanwhile, e.g. a tab picked to leave the page.
      if (document.activeElement !== document.body) return;
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    },
    [previous],
  );
}

export function SettingsPage({ vaultRoot, noteCount, onOpenFile }: SettingsPageProps) {
  const section = useSettingsView((state) => state.section);
  const openSection = useSettingsView((state) => state.open);
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const { ref, value: isNarrow } = useWidthValue<HTMLDivElement, boolean>(false, (width) => width < NARROW_PX);
  const scrollRef = useRef<HTMLDivElement>(null);
  const cancelGlide = useSmoothWheelScroll(scrollRef);
  useCloseOnEscape();
  useRestoreFocus();

  useEffect(() => {
    cancelGlide.current();
    scrollRef.current?.scrollTo({ top: 0 });
  }, [section, query, cancelGlide]);

  const content: Record<SettingsSectionId, ReactNode> = {
    appearance: <AppearanceSection />,
    notes: <NotesSection />,
    agents: <AgentsSection vaultRoot={vaultRoot} />,
    terminal: <TerminalSection />,
    vault: <VaultSection vaultRoot={vaultRoot} noteCount={noteCount} onOpenFile={onOpenFile} />,
    data: <DataSection vaultRoot={vaultRoot} />,
    shortcuts: <ShortcutsSection />,
    about: <AboutSection />,
  };
  const shown = SETTINGS_SECTIONS.filter(({ id }) => query || id === section);

  return (
    <div ref={ref} role="region" aria-label="Settings" className={`flex h-full min-h-0 ${isNarrow ? 'flex-col' : ''}`}>
      <div
        className={isNarrow ? 'shrink-0 border-b border-border-subtle px-4 pt-3' : 'relative shrink-0 border-r border-border-subtle px-3 py-5'}
        data-live-width={NAV_WIDTH_VAR}
        style={isNarrow ? undefined : { width: liveWidth(NAV_WIDTH_VAR) }}
      >
        {!isNarrow && (
          <div className="group flex justify-center pb-5">
            {/* Same mark and size as the agents rail; turns when you switch section. */}
            <BrandGlyph spinKey={section} className="block h-[39px] w-[52px]" />
          </div>
        )}
        <label className="flex items-center gap-2 border border-border px-2 py-1.5 text-fg-faint transition-colors duration-panel ease-panel focus-within:border-fg-prominent">
          <MagnifyingGlass size={ICON_SIZE.md} className="shrink-0" />
          <input
            autoFocus
            type="text"
            value={search}
            spellCheck={false}
            placeholder="Search settings"
            aria-label="Search settings"
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || !search) return;
              event.stopPropagation();
              setSearch('');
            }}
            className="w-full min-w-0 bg-transparent text-sm text-fg-prominent outline-none placeholder:text-fg-faint"
          />
        </label>
        <nav aria-label="Settings sections" className={isNarrow ? 'flex overflow-x-auto py-2' : 'mt-4 flex flex-col'}>
          {SETTINGS_SECTIONS.map(({ id, label, Icon }) => {
            const isActive = !query && id === section;
            return (
              <button
                key={id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => {
                  setSearch('');
                  openSection(id);
                }}
                className={`flex shrink-0 items-center gap-2 px-2 py-1.5 text-left text-md transition-colors duration-panel ease-panel focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-[var(--fg-prominent)] ${
                  isActive ? 'bg-border-subtle text-fg-prominent' : 'text-fg-muted hover:text-fg-prominent'
                }`}
              >
                {/* The top row is short on space. */}
                {!isNarrow && <Icon size={ICON_SIZE.md} className="shrink-0" />}
                {label}
              </button>
            );
          })}
        </nav>
        {!isNarrow && (
          <ResizeHandle
            side="left"
            cssVar={NAV_WIDTH_VAR}
            minPx={NAV_MIN_PX}
            maxPx={NAV_MAX_PX}
            onResizeEnd={(widthPx) => localStorage.setItem(NAV_WIDTH_KEY, String(widthPx))}
          />
        )}
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {!query && section === 'notes' && <NotePreview vaultRoot={vaultRoot} />}
        <div ref={scrollRef} className="no-scrollbar min-h-0 flex-1 overflow-y-auto">
          <SettingsSearch.Provider value={query}>
            <div className="settings-results mx-auto max-w-[45rem] px-6 pb-16 pt-6">
              {shown.map(({ id, label }) => (
                <div key={id} className="settings-section">
                  <h2 className="pb-3 text-xl font-semibold text-[var(--fg-full)]">{label}</h2>
                  {content[id]}
                </div>
              ))}
              <p className="settings-empty text-md text-fg-muted">No settings match “{search.trim()}”.</p>
            </div>
          </SettingsSearch.Provider>
        </div>
      </div>
    </div>
  );
}
