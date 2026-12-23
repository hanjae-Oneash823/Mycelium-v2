// Form controls. Native inputs underneath, so keyboard and screen-reader behavior come from the browser.
import { useId, useState, type CSSProperties, type ReactNode } from 'react';

const FOCUS_RING =
  'outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-[var(--fg-prominent)]';
/** Same ring, for a label wrapping a visually hidden input. */
const FOCUS_RING_WITHIN =
  'has-[:focus-visible]:outline has-[:focus-visible]:outline-1 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-[var(--fg-prominent)]';

interface TextButtonProps {
  children: ReactNode;
  onClick?: () => void;
  /** Submits the form it's in. */
  isSubmit?: boolean;
  isDisabled?: boolean;
  isDanger?: boolean;
  /** Just the text; only hovering fills it. */
  isPlain?: boolean;
  label?: string;
}

export function TextButton({ children, onClick, isSubmit = false, isDisabled = false, isDanger = false, isPlain = false, label }: TextButtonProps) {
  return (
    <button
      type={isSubmit ? 'submit' : 'button'}
      onClick={onClick}
      disabled={isDisabled}
      aria-label={label}
      className={`shrink-0 whitespace-nowrap border text-sm transition-colors duration-panel ease-panel disabled:opacity-40 ${FOCUS_RING} ${isPlain ? 'px-1' : 'px-2.5 py-1'} ${
        isDanger
          ? `${isPlain ? 'border-transparent' : 'border-accent-link-broken'} text-accent-link-broken enabled:hover:bg-accent-link-broken enabled:hover:text-on-accent`
          : `${isPlain ? 'border-transparent enabled:hover:bg-border-subtle' : 'border-border enabled:hover:border-border-strong'} text-fg-muted enabled:hover:text-fg-prominent`
      }`}
    >
      {children}
    </button>
  );
}

interface SwitchProps {
  label: string;
  isOn: boolean;
  onChange: (isOn: boolean) => void;
}

export function Switch({ label, isOn, onChange }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={isOn}
      aria-label={label}
      onClick={() => onChange(!isOn)}
      className={`relative h-4 w-7 shrink-0 border transition-colors duration-panel ease-panel ${FOCUS_RING} ${
        isOn ? 'border-fg-prominent bg-fg-prominent' : 'border-border-strong bg-transparent'
      }`}
    >
      {/* The leading edge arrives before the trailing one, so the box stretches a little on the way. */}
      <span
        aria-hidden
        className={`absolute inset-y-0.5 motion-reduce:transition-none ${
          isOn
            ? 'left-3.5 right-0.5 bg-bg [transition:right_180ms_ease-out,left_300ms_ease-out,background-color_300ms]'
            : 'left-0.5 right-3.5 bg-fg-muted [transition:left_180ms_ease-out,right_300ms_ease-out,background-color_300ms]'
        }`}
      />
    </button>
  );
}

export interface Choice<T extends string | number> {
  value: T;
  label: string;
  /** Drawn before (segmented) or above (tiles) the label. */
  sample?: ReactNode;
}

interface ChoiceProps<T extends string | number> {
  label: string;
  value: T | null;
  choices: ReadonlyArray<Choice<T>>;
  onChange: (value: T) => void;
}

/** A few short options in one row. */
export function Segmented<T extends string | number>({ label, value, choices, onChange }: ChoiceProps<T>) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className="flex shrink-0 border border-border">
      {choices.map((choice) => {
        const isPicked = choice.value === value;
        return (
          <label
            key={choice.value}
            className={`relative flex cursor-pointer items-center gap-1.5 whitespace-nowrap px-2.5 py-1 text-sm transition-colors duration-panel ease-panel ${FOCUS_RING_WITHIN} ${
              isPicked ? 'bg-fg-prominent text-bg' : 'text-fg-muted hover:bg-border-subtle hover:text-fg-prominent'
            }`}
          >
            <input type="radio" name={name} className="sr-only" checked={isPicked} onChange={() => onChange(choice.value)} />
            {choice.sample}
            {choice.label}
          </label>
        );
      })}
    </div>
  );
}

/** Options worth seeing before picking (fonts, color themes), as a grid. */
export function ChoiceTiles<T extends string | number>({ label, value, choices, onChange }: ChoiceProps<T>) {
  const name = useId();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid w-full gap-1.5"
      style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(8.5rem, 1fr))' }}
    >
      {choices.map((choice) => {
        const isPicked = choice.value === value;
        return (
          <label
            key={choice.value}
            className={`relative flex cursor-pointer flex-col gap-1 border px-3 py-2 transition-colors duration-panel ease-panel ${FOCUS_RING_WITHIN} ${
              isPicked
                ? 'border-fg-prominent text-fg-prominent'
                : 'border-border-subtle text-fg-muted hover:border-border-strong hover:text-fg-prominent'
            }`}
          >
            <input type="radio" name={name} className="sr-only" checked={isPicked} onChange={() => onChange(choice.value)} />
            {choice.sample}
            <span className="truncate text-xs">{choice.label}</span>
          </label>
        );
      })}
    </div>
  );
}

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** Shown after the number ("px", "%"). */
  unit?: string;
  onChange: (value: number) => void;
}

/** Drag for feel, or type an exact number (Enter or leaving the field applies it). */
export function Slider({ label, value, min, max, step, unit = '', onChange }: SliderProps) {
  /** What's being typed; null while the field just mirrors the value. */
  const [draft, setDraft] = useState<string | null>(null);

  function commit() {
    const typed = Number(draft?.trim().replace(',', '.'));
    if (draft?.trim() && Number.isFinite(typed)) onChange(typed);
    setDraft(null);
  }

  return (
    <div className="flex shrink-0 items-center gap-3">
      <input
        type="range"
        aria-label={label}
        className="control-slider w-36"
        style={{ '--fill': `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <span className="flex w-[4.25rem] items-center border border-border px-1.5 py-1 text-sm text-fg-prominent focus-within:border-fg-prominent">
        <input
          type="text"
          inputMode="decimal"
          aria-label={`${label}, exact value`}
          className="w-full min-w-0 bg-transparent text-right tabular-nums outline-none"
          value={draft ?? String(value)}
          onFocus={(event) => event.target.select()}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit();
            if (event.key === 'Escape' && draft !== null) {
              // Esc undoes the typing first; it only closes the page once there is nothing to undo.
              event.stopPropagation();
              setDraft(null);
            }
          }}
        />
        {unit && <span aria-hidden className="pl-0.5 text-fg-faint">{unit}</span>}
      </span>
    </div>
  );
}
