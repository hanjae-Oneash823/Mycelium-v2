import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { X } from '@phosphor-icons/react';
import { ICON_SIZE } from '../design/icons';
import type { NoteTab } from '../editor/noteTabs';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Segmented, Slider, TextButton, type Choice } from '../ui/controls';
import { writePdf, type PlacedImage } from './compileNote';
import { loadExportSettings, loadImageWidths, saveExportSettings, saveImageWidths, type ExportSettings, type ImageWidths } from './exportSettings';
import { pageLayout, type ColumnCount, type PageSize } from './pageLayout';
import { PdfPreview } from './PdfPreview';
import type { CodeBackground, FontStyle } from './typstTemplate';
import { MIN_IMAGE_PERCENT, usePdfPreview } from './usePdfPreview';

const COLUMN_CHOICES: ReadonlyArray<Choice<ColumnCount>> = [{ value: 1, label: 'Single' }, { value: 2, label: 'Double' }];
const PAGE_CHOICES: ReadonlyArray<Choice<PageSize>> = [
  { value: 'a4', label: 'A4' },
  { value: 'letter', label: 'Letter' },
  { value: 'a5', label: 'A5' },
  { value: 'long', label: 'One long page' },
];
const FONT_CHOICES: ReadonlyArray<Choice<FontStyle>> = [{ value: 'serif', label: 'Serif' }, { value: 'sans', label: 'Sans serif' }];
const CODE_CHOICES: ReadonlyArray<Choice<CodeBackground>> = [
  { value: 'white', label: 'White' },
  { value: 'grey', label: 'Light grey' },
  { value: 'dark', label: 'Dark' },
];
type Scope = 'tab' | 'all';
const SCOPE_CHOICES: ReadonlyArray<Choice<Scope>> = [{ value: 'tab', label: 'This tab' }, { value: 'all', label: 'All tabs' }];

/** What the page really has: one long page is always a single column. */
const columnsOf = ({ pageSize, columns }: ExportSettings) => pageLayout(pageSize, columns).columns;

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** A name the file system takes, always ending in `.pdf`. */
function pdfFileName(name: string): string {
  const base = name.trim().replace(/\.pdf$/i, '').replace(/[/:\\]/g, '-').replace(/^\.+/, '');
  return `${base || 'note'}.pdf`;
}

function countOf(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-1.5">
      <span className="text-xs text-fg-muted">{label}</span>
      {children}
    </div>
  );
}

interface PdfExportDialogProps {
  notePath: string;
  title: string;
  tabs: readonly NoteTab[];
  activeTab: number;
  /** An image's path as written in the note → its absolute path. */
  resolveImage: (url: string) => string;
  onClose: () => void;
}

/** Waits for the remembered options, so the preview isn't typeset twice. */
export function PdfExportDialog(props: PdfExportDialogProps) {
  const [settings, setSettings] = useState<ExportSettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadExportSettings().then(setSettings, (reason: unknown) => setError(messageOf(reason)));
  }, []);

  if (error) return <ConfirmDialog message={`Couldn’t open PDF export: ${error}`} confirmLabel="ok" onConfirm={props.onClose} onCancel={props.onClose} />;
  return settings && createPortal(<ExportForm {...props} initial={settings} />, document.body);
}

function ExportForm({ notePath, title, tabs, activeTab, resolveImage, onClose, initial }: PdfExportDialogProps & { initial: ExportSettings }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [settings, setSettings] = useState(initial);
  const [fileName, setFileName] = useState(() => pdfFileName(title));
  const [scope, setScope] = useState<Scope>('tab');
  const [sections, setSections] = useState(() => [{ name: null as string | null, text: tabs[activeTab]?.text ?? '' }]);
  const [widths, setWidths] = useState<ImageWidths>(() => loadImageWidths(notePath, columnsOf(initial)));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isWriting, setIsWriting] = useState(false);
  const [isAskingReplace, setIsAskingReplace] = useState(false);
  const [outcome, setOutcome] = useState<{ savedPath: string } | { error: string } | null>(null);
  const isLong = settings.pageSize === 'long';
  const { preview, error, isBusy } = usePdfPreview({ title, sections, ...settings, widths, resolveImage });
  const selected = preview?.images.find((image) => image.id === selectedId) ?? null;

  useEffect(() => dialogRef.current?.focus(), []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && !isAskingReplace && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, isAskingReplace]);

  function change(patch: Partial<ExportSettings>) {
    const next = { ...settings, ...patch };
    setSettings(next);
    setOutcome(null);
    if (columnsOf(next) !== columnsOf(settings)) setWidths(loadImageWidths(notePath, columnsOf(next)));
    saveExportSettings(next).catch((reason: unknown) => console.error('[pdf export] options not saved', reason));
  }

  function pickScope(next: Scope) {
    setScope(next);
    setSelectedId(null);
    setOutcome(null);
    setSections(next === 'all' ? tabs.map(({ name, text }) => ({ name, text })) : [{ name: null, text: tabs[activeTab]?.text ?? '' }]);
  }

  function changeWidths(next: ImageWidths) {
    setWidths(next);
    setOutcome(null);
    saveImageWidths(notePath, columnsOf(settings), next);
  }

  const resize = (image: PlacedImage, percent: number) => changeWidths({ ...widths, [image.key]: percent });
  const resetSize = (image: PlacedImage) => changeWidths(Object.fromEntries(Object.entries(widths).filter(([key]) => key !== image.key)));

  async function pickFolder() {
    const folder = await openDialog({ directory: true, defaultPath: settings.folder, title: 'Save PDF to' });
    if (typeof folder === 'string') change({ folder });
  }

  async function save(isReplacing: boolean) {
    if (!preview) return;
    setIsAskingReplace(false);
    setIsWriting(true);
    setOutcome(null);
    const name = pdfFileName(fileName);
    const path = `${settings.folder.replace(/\/$/, '')}/${name}`;
    setFileName(name);
    try {
      if (await writePdf(preview.input, path, isReplacing)) setOutcome({ savedPath: path });
      else setIsAskingReplace(true);
    } catch (reason: unknown) {
      setOutcome({ error: messageOf(reason) });
    } finally {
      setIsWriting(false);
    }
  }

  const problems = preview && [
    preview.failedEquations > 0 && `${countOf(preview.failedEquations, 'equation')} couldn’t be converted and will show as source.`,
    preview.failedImages > 0 && `${countOf(preview.failedImages, 'image')} couldn’t be read and will show as a placeholder.`,
  ].filter(Boolean);
  const failure = error ? `Couldn’t make the preview: ${error}` : outcome && 'error' in outcome ? outcome.error : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onMouseDown={onClose}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal
        aria-label="Export as PDF"
        tabIndex={-1}
        onMouseDown={(event) => event.stopPropagation()}
        className="flex h-[88vh] w-[1200px] max-w-[94vw] overflow-hidden rounded-tab border border-border bg-bg outline-none"
        style={{ fontFamily: 'var(--font-family)', fontSize: 'var(--font-size-md)' }}
      >
        <div className="relative min-w-0 flex-1 bg-border-subtle" aria-busy={isBusy}>
          {preview && <PdfPreview preview={preview} selectedId={selectedId} onSelect={setSelectedId} onResize={resize} />}
          {!preview && !error && <p className="absolute inset-0 flex items-center justify-center text-sm text-fg-muted">Typesetting…</p>}
        </div>

        <div className="flex w-[290px] shrink-0 flex-col border-l border-border">
          <div className="flex items-center justify-between px-4 pb-1 pt-3">
            <h2 className="font-semibold text-fg-prominent">Export as PDF</h2>
            <button type="button" aria-label="Close" onClick={onClose} className="rounded-row p-1 text-fg-muted hover:bg-border-subtle hover:text-fg-prominent">
              <X size={ICON_SIZE.md} />
            </button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-3">
            {tabs.length > 1 && (
              <Row label="Include">
                <Segmented label="Include" value={scope} choices={SCOPE_CHOICES} onChange={pickScope} />
              </Row>
            )}
            <Row label="Page size">
              <select
                aria-label="Page size"
                value={settings.pageSize}
                onChange={(event) => change({ pageSize: event.target.value as PageSize })}
                className="w-full border border-border bg-bg px-2 py-1 text-sm text-fg-prominent outline-none focus-visible:border-fg-prominent"
              >
                {PAGE_CHOICES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </select>
            </Row>
            <Row label="Columns">
              {isLong
                ? <span className="text-sm text-fg-faint">One long page has a single column.</span>
                : <Segmented label="Columns" value={settings.columns} choices={COLUMN_CHOICES} onChange={(columns) => change({ columns })} />}
            </Row>
            <Row label="Font">
              <Segmented label="Font" value={settings.font} choices={FONT_CHOICES} onChange={(font) => change({ font })} />
            </Row>
            {preview?.hasCode && (
              <Row label="Code background">
                <Segmented label="Code background" value={settings.codeBackground} choices={CODE_CHOICES} onChange={(codeBackground) => change({ codeBackground })} />
              </Row>
            )}
            {preview && preview.images.length > 0 && (
              <Row label={selected ? `Image ${preview.images.indexOf(selected) + 1} of ${preview.images.length}` : 'Images'}>
                {selected ? (
                  <>
                    <Slider
                      label="Image width"
                      unit="%"
                      min={MIN_IMAGE_PERCENT}
                      max={100}
                      step={1}
                      value={widths[selected.key] ?? Math.round((selected.width / preview.page.textWidthPt) * 100)}
                      onChange={(percent) => resize(selected, Math.round(Math.min(100, Math.max(MIN_IMAGE_PERCENT, percent))))}
                    />
                    {preview.page.columns === 2 && <span className="text-xs text-fg-faint">Over 50% spans both columns.</span>}
                    <TextButton isDisabled={widths[selected.key] === undefined} onClick={() => resetSize(selected)}>Reset size</TextButton>
                  </>
                ) : (
                  <span className="text-sm text-fg-faint">Click an image in the preview to resize it. Your note isn’t changed.</span>
                )}
              </Row>
            )}
            <Row label="File name">
              <input
                type="text"
                aria-label="File name"
                value={fileName}
                onChange={(event) => {
                  setFileName(event.target.value);
                  setOutcome(null);
                }}
                className="w-full border border-border bg-transparent px-2 py-1 text-sm text-fg-prominent outline-none focus:border-fg-prominent"
              />
            </Row>
            <Row label="Folder">
              <div className="flex w-full items-center gap-2">
                {/* Right-to-left, so a long path loses its start and keeps the folder's own name. */}
                <span title={settings.folder} className="min-w-0 flex-1 truncate text-left text-sm text-fg-prominent" style={{ direction: 'rtl' }}>
                  <bdi>{settings.folder}</bdi>
                </span>
                <TextButton onClick={() => void pickFolder()}>Choose…</TextButton>
              </div>
            </Row>
          </div>
          <div className="flex flex-col gap-2 border-t border-border px-4 py-3" aria-live="polite">
            {problems?.map((problem) => <p key={String(problem)} className="text-xs text-accent-warning">{problem}</p>)}
            {failure && <p className="text-xs text-accent-link-broken">{failure}</p>}
            {outcome && 'savedPath' in outcome && (
              <div className="flex items-center justify-between gap-2 text-sm text-accent-tag">
                Saved
                <TextButton onClick={() => void revealItemInDir(outcome.savedPath)}>Show in Finder</TextButton>
              </div>
            )}
            <button
              type="button"
              disabled={!preview || isBusy || isWriting || error !== null}
              onClick={() => void save(false)}
              className="w-full border border-fg-prominent bg-fg-prominent px-3 py-1.5 text-sm font-medium text-bg transition-opacity duration-panel ease-panel hover:opacity-90 disabled:opacity-40"
            >
              {isWriting ? 'Exporting…' : 'Export'}
            </button>
          </div>
        </div>
      </div>
      {isAskingReplace && (
        <div onMouseDown={(event) => event.stopPropagation()}>
          <ConfirmDialog
            message={`“${fileName}” is already in this folder. Replace it?`}
            confirmLabel="replace"
            onConfirm={() => void save(true)}
            onCancel={() => setIsAskingReplace(false)}
          />
        </div>
      )}
    </div>
  );
}
