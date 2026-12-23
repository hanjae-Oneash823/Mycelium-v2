import { syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { codeHighlightStyle } from './codeHighlight';

const SELECT_CHEVRON =
  `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='5' fill='none' stroke='%23888' stroke-width='1.4'%3E%3Cpath d='M1 .8l3 3 3-3'/%3E%3C/svg%3E")`;

export const auxinSyntaxHighlighting = syntaxHighlighting(codeHighlightStyle);

/** How far a heading line sits left of the content column's normal edge —
 *  0, so headings align flush with body text rather than outdenting past
 *  it. Exported so Editor.tsx's title field — visually a heading
 *  (large/bold, its own line) but a separate React `<textarea>`, not a `# `
 *  markdown node this file's own decorations ever touch — can match it,
 *  instead of silently drifting out of sync as this value gets tuned. */
export const HEADING_LEFT_OFFSET_PX = '0px';

/** CodeMirror's built-in `.cm-line` left padding (base theme: `0 2px 0 6px`) —
 *  where body and heading text actually start inside `.cm-content`. Editor.tsx's
 *  title block aligns to this. */
export const LINE_TEXT_INSET_PX = '6px';

/** Side padding of the text column (.cm-content and Editor.tsx's title block): the full
 *  --space-content-lg while the column is at its max width, then shrinking 1px per 2px of pane lost
 *  (so the text width holds) down to 0 in a thin pane, leaving the toc gutter as the only margin.
 *  A JS constant, not a :root token, because --tab-column-shift is set below :root. */
export const COLUMN_INLINE_PADDING =
  'clamp(0px, calc((100% - var(--width-content-max) - 2 * var(--space-toc-gutter) - 2 * var(--tab-column-shift, 0px)) / 2 + var(--space-content-lg)), var(--space-content-lg))';

/** `--color-heading` at `percent` strength, the rest the body text color — mixed in oklch so the hue holds. */
function headingColor(percent: number): string {
  return `color-mix(in oklch, var(--color-heading) ${percent}%, var(--color-fg))`;
}

/** A heading `extra` em bigger than body text, scaled by the Notes settings. */
function headingSize(extra: number): string {
  return `calc(1em + ${extra}em * var(--note-heading-size))`;
}

/** Room above and below a heading level, scaled by the Notes settings. */
function headingGaps(above: string, below: string): { paddingTop: string; paddingBottom: string } {
  return {
    paddingTop: `calc(var(${above}) * var(--note-heading-above))`,
    paddingBottom: `calc(var(${below}) * var(--note-heading-below))`,
  };
}

/** How rendered markdown looks (the `cm-md-*` classes hideSyntaxPlugin.ts puts on), shared by the note
 *  editor and canvas cards. Spread after a theme's own `.cm-line` rule, which these override. */
export const markdownStyles: Parameters<typeof EditorView.theme>[0] = {
  // Markdown syntax marks, shown only while the cursor is on that line —
  // muted "meta" color so raw ** # [[ ]] read as punctuation, not content.
  '.cm-md-mark': {
    color: 'var(--border-strong)',
  },
  // Amber fades toward the body text color with depth: H1 full, H6 mostly neutral.
  '.cm-md-heading-1': { fontSize: headingSize(0.75), fontWeight: '600', color: headingColor(100) },
  '.cm-md-heading-2': { fontSize: headingSize(0.4), fontWeight: '600', color: headingColor(82) },
  '.cm-md-heading-3': { fontSize: headingSize(0.2), fontWeight: '600', color: headingColor(66) },
  '.cm-md-heading-4': { fontWeight: '600', color: headingColor(52) },
  '.cm-md-heading-5': { fontWeight: '600', color: headingColor(40) },
  '.cm-md-heading-6': { fontWeight: '600', color: headingColor(30) },
  // `.cm-scroller`'s ambient line-height (1.6) is a multiplier of each
  // line's own font-size — on a heading's larger text that compounds into
  // a much bigger gap than the same ratio gives body text. Tighter,
  // heading-appropriate leading for the heading's own (possibly wrapped)
  // text; the gap *below* it comes from `--space-line-gap-heading` below,
  // unless `.cm-md-heading-tight-below` overrides it to 0 (see
  // emitHeading) — a heading followed by ordinary text gets its own
  // (larger-than-paragraph) after-space, but a subheading directly
  // beneath it stays flush.
  // `marginLeft` lives here (block-level, so it applies to *every* wrapped
  // visual row of the heading, not just the first) rather than on the icon
  // widget alone — a negative margin on an inline child only shifts its
  // own row; a wrapped second line has no icon on it and would otherwise
  // fall back to the unshifted body-text column, misaligned from line one.
  // This does re-open a known CM6 quirk this app has hit before (a
  // Decoration.line()'s class can be silently dropped on the line right
  // after a hidden block region — e.g. a just-collapsed heading section —
  // the old heading chevron used to need it), but
  // `paddingTop`/`lineHeight` already ride the same class today with no
  // reported issue, so this isn't taking on new risk beyond what already
  // exists. `lineHeight` tightened from 1.6-multiplied-of-heading-size
  // (1.25) to 1.15 — a wrapped heading's own rows were sitting further
  // apart than the heading's size actually called for.
  '.cm-md-heading-line-1, .cm-md-heading-line-2, .cm-md-heading-line-3, .cm-md-heading-line-4, .cm-md-heading-line-5, .cm-md-heading-line-6':
    { lineHeight: '1.15', marginLeft: HEADING_LEFT_OFFSET_PX },
  // Extra room *above and below* a heading, both scaled by level — a
  // bigger header pulls a bigger break on both sides, though before stays
  // the dominant gap at every level (see the --space-line-gap-heading-*
  // comment in tokens.css) so a header still reads as glued to the
  // content it introduces rather than centered between two equal gaps.
  // `.cm-md-heading-tight-below` (below) still overrides paddingBottom to
  // 0 when a subheading follows directly — that stays flush regardless.
  '.cm-md-heading-line-1': headingGaps('--space-content-xl', '--space-line-gap-heading-1'),
  '.cm-md-heading-line-2': headingGaps('--space-content-lg', '--space-line-gap-heading-2'),
  '.cm-md-heading-line-3, .cm-md-heading-line-4, .cm-md-heading-line-5, .cm-md-heading-line-6':
    headingGaps('--space-content-md', '--space-line-gap-heading-3'),
  // `.cm-content` already pads its top edge — a heading sitting right at
  // the start of the body (nothing before it but a folded frontmatter
  // block, or nothing at all) would otherwise stack its own before-gap on
  // top of that, landing further down than every other note's opening
  // line. Cancels back to flush with the content box's own top padding.
  '.cm-md-heading-first': { paddingTop: '0' },
  '.cm-md-heading-tight-below': { paddingBottom: '0' },
  // Small and muted deliberately — a marker that this line is a heading,
  // not a second focal point competing with the heading text itself.
  // `border-strong` is the same muted tone `.cm-md-mark` uses for the raw
  // `#`/`**`/etc. this icon is standing in for.
  // `marginLeft` used to live here rather than on `.cm-md-heading-line-N`
  // (see that rule above for why, and for the CM6 dropped-class quirk this
  // sidestepped — confirmed with a plain list line losing its own class
  // the same way, so it's a general CM6 quirk, not heading-specific).
  // Moved to the line class so a wrapped heading's second+ row gets the
  // same left offset as its first, which an inline widget's own margin
  // can never reach across a soft-wrap.
  '.cm-md-strong': { fontWeight: '700' },
  '.cm-md-emphasis': { fontStyle: 'italic' },
  '.cm-md-highlight': {
    backgroundColor: 'color-mix(in srgb, var(--accent-warning) 35%, transparent)',
    borderRadius: '2px',
  },
  '.cm-md-inline-code': {
    fontFamily: 'var(--font-family-mono)',
    backgroundColor: 'var(--border-subtle)',
    padding: '0 4px',
  },
  // A fenced block is a card built from its lines (codeBlockDecorations.ts).
  // `.cm-line` in the selector outranks the list and quote line styles, for a
  // block inside one. `relative` anchors the toolbar and the line numbers,
  // which noteStyles.css draws.
  '.cm-line.cm-md-codeblock-line': {
    position: 'relative',
    backgroundColor: 'var(--border-subtle)',
    padding: '0 14px',
    textIndent: '0',
    fontFamily: 'var(--font-family-mono)',
  },
  '.cm-line.cm-md-codeblock-line-first': { borderRadius: '8px 8px 0 0' },
  // The gap under the card is padding with the background clipped off it:
  // CodeMirror can't measure line margins.
  '.cm-line.cm-md-codeblock-line-last': {
    paddingBottom: 'var(--space-content-sm)',
    clipPath: 'inset(0 0 var(--space-content-sm) 0 round 0 0 8px 8px)',
  },
  // The card's outline, one piece per line. Drawn over the line rather than as
  // its own border, which would stop at the clip above without a bottom edge.
  '.cm-line.cm-md-codeblock-line::after': {
    content: '""',
    position: 'absolute',
    inset: '0',
    border: '0 solid var(--border-default)',
    borderLeftWidth: '1px',
    borderRightWidth: '1px',
    pointerEvents: 'none',
  },
  '.cm-line.cm-md-codeblock-line-first::after': { borderTopWidth: '1px', borderRadius: '8px 8px 0 0' },
  '.cm-line.cm-md-codeblock-line-last::after': {
    bottom: 'var(--space-content-sm)',
    borderBottomWidth: '1px',
    borderRadius: '0 0 8px 8px',
  },
  // A fence line without the caret: just the card's top or bottom padding.
  '.cm-line.cm-md-codeblock-fence': { fontSize: '0', lineHeight: '10px' },
  '.cm-md-code-toolbar': {
    position: 'absolute',
    top: '6px',
    right: '6px',
    zIndex: '1',
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
    borderRadius: '5px',
    // The card's own tint over the page color, so code running under it stays hidden.
    background: 'linear-gradient(var(--border-subtle), var(--border-subtle)), var(--color-bg)',
    fontFamily: 'var(--font-family)',
    fontSize: 'var(--font-size-sm)',
    lineHeight: '20px',
    opacity: '0',
    transition: 'opacity 120ms',
  },
  '.cm-md-code-toolbar[data-visible], .cm-md-code-toolbar:focus-within': { opacity: '1' },
  '.cm-md-code-toolbar select, .cm-md-code-toolbar button': {
    height: '22px',
    border: 'none',
    borderRadius: '4px',
    backgroundColor: 'transparent',
    color: 'var(--fg-muted)',
    font: 'inherit',
    cursor: 'pointer',
  },
  '.cm-md-code-toolbar button': { display: 'flex', alignItems: 'center', padding: '0 4px' },
  '.cm-md-code-toolbar select': {
    appearance: 'none',
    padding: '0 18px 0 6px',
    // Mid-grey chevron, readable on both themes.
    background: `transparent ${SELECT_CHEVRON} no-repeat right 6px center`,
    textAlign: 'right',
    textAlignLast: 'right',
  },
  '.cm-md-code-toolbar select:disabled': { padding: '0 6px', backgroundImage: 'none', opacity: '1', cursor: 'default' },
  '.cm-md-code-toolbar :is(select:enabled, button):is(:hover, :focus-visible)': {
    backgroundColor: 'var(--border-default)',
    color: 'var(--fg-prominent)',
  },
  // The native popup's own rows (drawn by the page outside macOS).
  '.cm-md-code-toolbar option': { background: 'var(--color-bg)', color: 'var(--color-fg)' },
  // Tighter than the ordinary `.cm-line` gap (but not flush like a code
  // block) — a list's rows should read as one grouped unit, not stack up
  // with the same breathing room ordinary paragraphs get.
  //
  // `paddingLeft`/`textIndent` together are the standard hanging-indent
  // trick: the marker+gap (bullet width 9px + its 8px marginRight, see
  // cm-md-list-bullet) only offsets line 1's *inline* content — a
  // soft-wrapped continuation row of that same source line otherwise
  // falls back to the block's own left edge, landing flush with the
  // bullet instead of under line 1's text. Reserving that same 17px as
  // padding, then pulling line 1 back by the same amount via a negative
  // text-indent (which, unlike padding, only ever affects a block's first
  // line), makes every row — wrapped or not — line up at one column.
  // `margin-left` on `.cm-md-list-depth-N` below adds nesting indent on
  // top of this without fighting it for the same `padding-left` property.
  '.cm-md-list-line': { paddingBottom: 'var(--space-line-gap-list)', paddingLeft: '17px', textIndent: '-17px' },
  // An ordered item's marker+gap footprint is wider than a bullet's (see
  // cm-md-list-number's own comment: 20px numeral column + 6px gap = 26px,
  // vs. the bullet's 17px) — overrides the hanging-indent pair above to
  // match, so a numbered list's wrapped rows land under its own text
  // instead of a bullet-sized indent that's too narrow for its marker.
  '.cm-md-list-line-ordered': { paddingLeft: '26px', textIndent: '-26px' },
  // The line right before non-list content follows (see emitListItemLines
  // in hideSyntaxPlugin.ts) — falls back to the ordinary paragraph gap so
  // leaving a list reads as a real block break, not a jump cut straight
  // from the list's own tight internal rhythm.
  // Its own token, not --space-line-gap (the ordinary paragraph gap) —
  // slightly more than a plain paragraph break, so leaving a list reads
  // as a slightly more deliberate block break, without also inflating
  // ordinary paragraph-to-paragraph spacing everywhere else.
  '.cm-md-list-line-last': { paddingBottom: 'var(--space-content-sm)' },
  // Line introducing a list (hideSyntaxPlugin.ts): tighter than the gap below the list.
  '.cm-md-before-list': { paddingBottom: 'var(--space-line-gap-list)' },
  // Full-contrast, not muted — Notion's own bullets are solid, same
  // color as the item's text, and read as a clear anchor for each item;
  // a muted bullet at small size read as a faint mark rather than a
  // bullet once compared side by side against that.
  //
  // Fixed pixel box + `vertical-align`/`transform` nudge, the same
  // precise-positioning approach `.cm-callout-icon`
  // already use — the SVG shape (ListBulletWidget in hideSyntaxPlugin.ts)
  // is drawn to fill this box exactly, so it sits consistently centered on
  // the text's x-height regardless of font, instead of drifting with
  // whatever a `•` glyph's own baseline/size happens to be in the active
  // font. Width/height/marginRight live on the depth-scoped classes below,
  // not here, so depth is legible from icon size too.
  '.cm-md-list-bullet': {
    display: 'inline-block',
    position: 'relative',
    verticalAlign: 'middle',
    transform: 'translateY(-1px)',
    color: 'var(--color-fg)',
  },
  '.cm-md-list-bullet svg': { display: 'block', width: '100%', height: '100%' },
  // Icon shrinks a px per level while `width + marginRight` is kept at a
  // constant 17px total across all five — that sum is exactly what
  // `.cm-md-list-line`'s `padding-left`/`text-indent` hanging-indent above
  // reserves, so varying the size split between icon and gap (rather than
  // the total) keeps every depth's wrapped-line alignment exact instead of
  // drifting a few px at deeper nesting.
  '.cm-md-list-bullet-depth-0': { width: '11px', height: '11px', marginRight: '6px' },
  '.cm-md-list-bullet-depth-1': { width: '10px', height: '10px', marginRight: '7px' },
  '.cm-md-list-bullet-depth-2': { width: '9px', height: '9px', marginRight: '8px' },
  '.cm-md-list-bullet-depth-3': { width: '8px', height: '8px', marginRight: '9px' },
  '.cm-md-list-bullet-depth-4': { width: '7px', height: '7px', marginRight: '10px' },
  // Hanging indent matches the box's width + margin (19px), so wrapped rows line up;
  // a numbered task adds its 26px number column.
  '.cm-md-list-line:has(.cm-md-task-checkbox)': { paddingLeft: '19px', textIndent: '-19px' },
  '.cm-md-list-line-ordered:has(.cm-md-task-checkbox)': { paddingLeft: '45px', textIndent: '-45px' },
  '.cm-md-task-checkbox': {
    width: '12px',
    height: '12px',
    margin: '0 7px 0 0',
    verticalAlign: 'middle',
    transform: 'translateY(-1px)',
    appearance: 'none',
    boxSizing: 'border-box',
    position: 'relative',
    border: '1px solid var(--fg-muted)',
    borderRadius: '0',
    background: 'transparent',
    transition: 'background-color 120ms ease, border-color 120ms ease',
  },
  // Opacity, not color, so links and tags inside a finished task dim too.
  '.cm-md-task-done': { textDecoration: 'line-through', opacity: 'var(--fg-opacity-muted)' },
  '.cm-md-task-checkbox:enabled:hover': { borderColor: 'var(--fg-full)' },
  '.cm-md-task-checkbox:focus-visible': { outline: '1px solid var(--fg-full)', outlineOffset: '2px' },
  // --workspace-accent is set on the app root (App.tsx).
  '.cm-md-task-checkbox:checked, .cm-md-task-checkbox:checked:enabled:hover': {
    background: 'var(--workspace-accent, var(--color-fg))',
    borderColor: 'var(--workspace-accent, var(--color-fg))',
  },
  '.cm-md-task-checkbox:checked::before': {
    content: '""',
    position: 'absolute',
    inset: '1px',
    background: 'var(--color-bg)',
    clipPath: 'polygon(15% 0, 50% 35%, 85% 0, 100% 15%, 65% 50%, 100% 85%, 85% 100%, 50% 65%, 15% 100%, 0 85%, 35% 50%, 0 15%)',
  },
  // Same controlled gap as the bullet above, now that hideSyntaxPlugin.ts
  // hides the raw space after the marker for both — an ordered list's
  // digits shouldn't sit any closer to their text than a bullet does.
  //
  // Fixed `width` + `text-align: right` (not just a `marginRight`, unlike
  // the bullet) — a numeral's own width varies with digit count ("1." vs
  // "12."), and without a reserved column that variation would show up as
  // one item's text starting further right than another's. Right-aligning
  // within that fixed column keeps the *gap* before the text constant
  // regardless of digit count — the numbers themselves fan out to the
  // left instead, same as a conventional `<ol>`. 20px comfortably fits
  // two digits at this font/size; a three-digit list (rare) would clip.
  '.cm-md-list-number': {
    display: 'inline-block',
    width: '20px',
    textAlign: 'right',
    color: 'var(--fg-muted)',
    fontVariantNumeric: 'tabular-nums',
    marginRight: '6px',
  },
  // Sole source of nesting indent — emitListMark in hideSyntaxPlugin.ts
  // now hides each item's raw leading whitespace outright, so unlike
  // before this isn't stacked on top of the source's own indentation; it
  // IS the indentation, which is what makes it a fixed, predictable step
  // per level instead of drifting with whatever whitespace happens to be
  // in the source.
  //
  // `margin`, not `padding` — `.cm-md-list-line` above already owns
  // `padding-left` for the bullet's hanging indent; a second `padding-left`
  // here would simply overwrite it (same declaration, same element) rather
  // than stack. Margin shifts the whole box (bullet included) right by
  // the nesting step without touching that reserved padding, so the
  // hanging indent still lines up correctly at every depth.
  //
  // Every depth — 0 included — carries `--space-list-indent-base`, so a
  // top-level list still reads as set off from surrounding paragraph text
  // instead of flush with it; deeper levels add the usual per-level step
  // on top of that same base, rather than starting fresh from 0.
  '.cm-md-list-depth-0': { marginLeft: 'var(--space-list-indent-base)' },
  '.cm-md-list-depth-1': { marginLeft: 'calc(var(--space-list-indent-base) + var(--space-list-indent))' },
  '.cm-md-list-depth-2': { marginLeft: 'calc(var(--space-list-indent-base) + var(--space-list-indent) * 2)' },
  '.cm-md-list-depth-3': { marginLeft: 'calc(var(--space-list-indent-base) + var(--space-list-indent) * 3)' },
  '.cm-md-list-depth-4': { marginLeft: 'calc(var(--space-list-indent-base) + var(--space-list-indent) * 4)' },
  // Ordinary quotes (not callouts). The look comes from the Notes settings (noteStyles.css);
  // the defaults here leave the line exactly like any other.
  '.cm-md-quote-line': {
    borderLeft: 'var(--note-quote-border)',
    backgroundColor: 'var(--note-quote-bg)',
    paddingLeft: 'var(--note-quote-inset)',
  },
  '.cm-md-quote-mark': { display: 'var(--note-quote-mark)' },
  // Base box shape: thin left/right border always on, top/bottom off by
  // default — `.cm-callout-line-top`/`-bottom` (added only to the
  // callout's first/last line) switch those on, so multi-line callouts
  // get one border wrapping the whole block instead of every line.
  '.cm-callout-line': {
    borderStyle: 'solid',
    borderLeftWidth: '1px',
    borderRightWidth: '1px',
    borderTopWidth: '0',
    borderBottomWidth: '0',
    paddingLeft: '8px',
    paddingRight: '8px',
    // No gap between a callout's own wrapped lines — like a code block,
    // it should read as one bordered unit. `-bottom` below restores the
    // gap, but only after the block as a whole.
    paddingBottom: '0',
  },
  // Padding lives here, not on the base `.cm-callout-line` rule above —
  // that rule applies to every wrapped line in a multi-line callout, and
  // padding there would open a gap between each of them instead of just
  // at the box's actual top and bottom edges.
  // A slight inner inset above the callout's own first line — this can't
  // be a `margin` (same CodeMirror line-height/arrow-key constraint as
  // `.cm-line` above), so it's not literally outside the border, but at
  // this low a background opacity it reads as breathing room rather than
  // box padding. Bumped from space-chrome-xs to space-chrome-sm to give a
  // touch more room than the bare minimum.
  '.cm-callout-line-top': { borderTopWidth: '1px', paddingTop: 'var(--space-chrome-sm)' },
  // Combines the callout box's own inner bottom inset (space-chrome-sm,
  // matching `-top` above) with the ordinary between-lines gap every line
  // gets (space-line-gap, see `.cm-line` above) into one `paddingBottom` —
  // previously the latter was a `marginBottom`, which is what has to stay
  // padding for CodeMirror's line-height accounting (and therefore
  // arrow-key navigation) to match what's actually on screen.
  '.cm-callout-line-bottom': {
    borderBottomWidth: '1px',
    paddingBottom: 'calc(var(--space-chrome-sm) + var(--space-line-gap))',
  },
  '.cm-callout-line-note': { backgroundColor: 'rgba(77, 200, 242, 0.08)', borderColor: 'var(--accent-link)' },
  '.cm-callout-line-tip': { backgroundColor: 'rgba(171, 229, 101, 0.08)', borderColor: 'var(--accent-tag)' },
  '.cm-callout-line-warning': { backgroundColor: 'rgba(233, 188, 97, 0.08)', borderColor: 'var(--accent-warning)' },
  '.cm-callout-line-danger': {
    backgroundColor: 'rgba(201, 119, 107, 0.08)',
    borderColor: 'var(--accent-link-broken)',
  },
  '.cm-callout-line-info': { backgroundColor: 'rgba(139, 130, 190, 0.08)', borderColor: 'var(--accent-info)' },
  // Real gap *outside* a callout's border (hideSyntaxPlugin.ts's
  // emitCallout decorates the ordinary, border-less line just before/after
  // one with these) — the callout's own top/bottom padding above is inside
  // the border and can only make the tinted box itself bigger, never open
  // space beyond it, and margin isn't safe here (see `.cm-line`'s own
  // comment on CodeMirror's line-height/arrow-key constraint). Declared
  // after every other line-type rule above (paragraph, heading, list, code
  // block) so this wins the cascade no matter what kind of line happens to
  // sit next to the callout.
  '.cm-callout-gap-before': { paddingBottom: 'var(--space-content-sm)' },
  '.cm-callout-gap-after': { paddingTop: 'var(--space-content-sm)' },
  // Deliberately NOT flex — a flex item ignores `vertical-align` entirely,
  // which is exactly why the two earlier attempts (a wrapper nudge, then
  // `vertical-align` on a flex child) only ever fixed the no-title case:
  // both relied on the wrapper's own box, which only has real text-driven
  // height there (the label sits inside it) — with a custom title, this
  // wrapper holds just the icon and the title is a separate sibling
  // decoration, so there's nothing for a flex-relative fix to anchor to.
  // Plain inline layout plus `vertical-align: middle` on the icon is
  // evaluated against the surrounding line box either way, so it's
  // consistent for both.
  '.cm-callout-icon-title': {},
  '.cm-callout-icon': {
    display: 'inline-block',
    width: '14px',
    height: '14px',
    marginRight: '5px',
    verticalAlign: 'middle',
    // `middle` alone still sits a hair low against this font — a pure
    // visual nudge on top of it, not a layout change, so it stays
    // consistent between the label-inside-widget and sibling-title cases.
    transform: 'translateY(-1px)',
  },
  '.cm-callout-icon svg': { display: 'block', width: '100%', height: '100%' },
  '.cm-callout-label': { fontWeight: '700' },
  '.cm-callout-title': { fontWeight: '700' },
  '.cm-callout-text-note': { color: 'var(--accent-link)' },
  '.cm-callout-text-tip': { color: 'var(--accent-tag)' },
  '.cm-callout-text-warning': { color: 'var(--accent-warning)' },
  '.cm-callout-text-danger': { color: 'var(--accent-link-broken)' },
  '.cm-callout-text-info': { color: 'var(--accent-info)' },
};

/** Outline numbers before headings (Settings → Notes), in each level's own size and color. Generated
 *  content, so they can't be edited, selected or copied. Notes only: canvas cards don't get them. */
const headingNumberStyles: typeof markdownStyles = {
  '.cm-line[data-heading-number]::before': {
    content: 'attr(data-heading-number)',
    display: 'var(--note-heading-number-display, none)',
    marginRight: '0.5em',
    opacity: '0.6',
  },
  ...Object.fromEntries(
    [1, 2, 3, 4, 5, 6].map((level) => [`.cm-md-heading-line-${level}::before`, markdownStyles[`.cm-md-heading-${level}`]]),
  ),
};

/**
 * CM6 theme sourced entirely from the design tokens (via their CSS custom
 * property mirror in tokens.css) — no hardcoded colors here, matching the
 * "one canonical source" rule the token system exists to enforce.
 */
export const auxinEditorTheme = EditorView.theme(
  {
    '&': {
      color: 'var(--color-fg)',
      backgroundColor: 'var(--color-bg)',
      fontFamily: 'var(--font-family-note)',
      fontSize: 'var(--font-size-base)',
      height: '100%',
    },
    '&.cm-focused': {
      outline: 'none',
    },
    '.cm-content': {
      // No inline padding: CM6 sizes full-line selection rects from .cm-content's border box, so side
      // padding would get highlighted. The side space comes out of maxWidth below instead (auto margins).
      padding: 'var(--space-content-md) 0',
      // Extra space below the last line so it can be scrolled up away from
      // the bottom edge instead of staying pinned there — CM6 otherwise
      // clamps scroll to the content's natural height.
      paddingBottom: 'var(--space-scroll-overscroll)',
      caretColor: 'var(--accent-caret)',
      // Never closer to the pane's edges than the contents dots' gutter, in a thin pane. A max-width, not a
      // width: this is a flex item of .cm-scroller with flex-grow, which would override a width.
      maxWidth: `calc(min(var(--width-content-max), calc(100% - 2 * var(--space-toc-gutter) - 2 * var(--tab-column-shift, 0px))) - 2 * ${COLUMN_INLINE_PADDING})`,
      transition: 'var(--transition-content-width)',
      margin: '0 auto',
      // Beside an always-visible tab column (Editor.tsx), the text and column are centered as one group: the
      // text slides right by half the column's width.
      position: 'relative',
      left: 'var(--tab-column-shift, 0px)',
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: 'var(--accent-caret)',
    },
    // Inverted (reverse-video) selection: a solid fg-colored background
    // layer (CM6 draws this separately from the text) paired with a
    // `::selection` rule that swaps the *text* to the bg color. CM6's own
    // base theme force-transparents `::selection`'s background-color with
    // `!important` (so it doesn't double up with this layer) but leaves
    // `color` alone, which is what makes the text-swap half possible here.
    // The `!important` here is needed too — CM6's base theme has its own
    // more specific `&dark.cm-focused > .cm-scroller > .cm-selectionLayer
    // .cm-selectionBackground` rule (`#233`) that otherwise wins while the
    // editor is focused, which is what was showing instead of this color.
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
      backgroundColor: 'var(--color-fg) !important',
    },
    '.cm-content ::selection': {
      color: 'var(--color-bg)',
    },
    '.cm-scroller': {
      fontFamily: 'var(--font-family-note)',
      // Tighter than Notion's own 1.5 — deliberately, so a paragraph's
      // wrapped rows sit close together while the *break* between separate
      // paragraphs (space-line-gap below) reads as the more distinct jump,
      // rather than the two being close to each other in scale.
      lineHeight: 'var(--note-line-height)',
      scrollbarWidth: 'none',
    },
    // Main editing area only — scoped to `.cm-scroller` so every other
    // scrollbar (sidebar, panels) keeps the app-wide dark-themed style.
    '.cm-scroller::-webkit-scrollbar': {
      display: 'none',
    },
    '.cm-gutters': {
      display: 'none',
    },
    '.cm-activeLine': {
      backgroundColor: 'transparent',
    },
    // Bare `https://...` URLs (bareUrlPlugin.ts) — styled in place, not
    // replaced by a widget, since a URL is meant to stay readable/copyable
    // as text. `cursor: pointer` signals it's clickable even though opening
    // it is gated behind Cmd/Ctrl+click while editable (see that file).
    // PDF anchors (`@p12`, anchorPlugin.ts).
    '.cm-pdf-anchor': {
      color: 'var(--accent-warning)',
      backgroundColor: 'rgba(233, 188, 97, 0.12)',
      borderRadius: '3px',
    },
    '.cm-bare-url': {
      color: 'var(--accent-link)',
      textDecoration: 'underline',
      cursor: 'pointer',
    },
    // `[text](url)` markdown links (markdownLinkPlugin.ts) — same treatment
    // as a bare URL, just applied to the label instead of the raw href,
    // since the `](url)` portion itself is hidden rather than shown.
    '.cm-md-link': {
      color: 'var(--accent-link)',
      textDecoration: 'underline',
      cursor: 'pointer',
    },
    // TeX rendered via KaTeX (mathPlugin.ts). Inline math sits on the text
    // baseline like any other inline element; block math gets its own
    // centered row with a little breathing room, same spirit as the image
    // widget's `outer`/centering wrapper.
    '.cm-md-math-inline': {
      color: 'var(--color-fg)',
    },
    '.cm-md-math-block': {
      display: 'block',
      textAlign: 'center',
      margin: '5px 0',
      color: 'var(--color-fg)',
    },
    '.cm-md-math-error': {
      color: 'var(--accent-link-broken)',
      fontFamily: 'var(--font-family-mono)',
      fontSize: '0.85em',
    },
    // GFM tables (tablePlugin.ts). `overflowX: auto` on the outer wrapper,
    // not the table itself, so a table wider than the content column scrolls
    // horizontally in place rather than blowing out the editor's own layout.
    '.cm-md-table-outer': {
      position: 'relative',
      display: 'grid',
      gridTemplateColumns: '1fr auto',
      margin: '8px 0',
    },
    '.cm-md-table-scroll': {
      // Rows grow to fit their text, so vertical scroll is never needed; a
      // horizontal bar only shows when dragged column widths exceed the page.
      overflowX: 'auto',
      overflowY: 'hidden',
      border: '1px solid var(--border-default)',
      borderRadius: '8px',
    },
    '.cm-md-table': {
      borderCollapse: 'separate',
      borderSpacing: '0',
      width: '100%',
      fontSize: '0.9em',
    },
    '.cm-md-table th, .cm-md-table td': {
      position: 'relative',
      borderRight: '1px solid var(--border-subtle)',
      borderBottom: '1px solid var(--border-subtle)',
      padding: '0',
      verticalAlign: 'top',
      transition: 'background-color 120ms ease',
    },
    '.cm-md-table th:last-child, .cm-md-table td:last-child': { borderRight: 'none' },
    '.cm-md-table tbody tr:last-child td': { borderBottom: 'none' },
    '.cm-md-table th': {
      fontWeight: '700',
      color: 'var(--fg-prominent)',
      backgroundColor: 'color-mix(in srgb, var(--color-fg) 6%, transparent)',
      borderBottomColor: 'var(--border-default)',
    },
    '.cm-md-table tbody tr:hover td': {
      backgroundColor: 'color-mix(in srgb, var(--color-fg) 3%, transparent)',
    },
    '.cm-md-table-cell': {
      padding: '7px 12px',
      minHeight: '1.4em',
      outline: 'none',
      whiteSpace: 'pre-wrap',
      // `break-word`, not `anywhere`: both wrap overlong words, but `anywhere` also drops a column's minimum
      // width to one character, so auto layout crushed short columns into a letter-per-line stack.
      overflowWrap: 'break-word',
      // Undo the `word-break: break-word` inherited from EditorView.lineWrapping — WebKit treats it like
      // `overflow-wrap: anywhere`, with the same one-character column minimum.
      wordBreak: 'normal',
      fontVariantNumeric: 'tabular-nums',
    },
    '.cm-md-table td:focus-within, .cm-md-table th:focus-within': {
      backgroundColor: 'color-mix(in srgb, var(--accent-link) 10%, transparent)',
      boxShadow: 'inset 0 0 0 1.5px var(--accent-link)',
    },
    '.cm-md-table-align': {
      position: 'absolute',
      top: '4px',
      right: '4px',
      display: 'flex',
      padding: '3px',
      border: 'none',
      borderRadius: '4px',
      background: 'transparent',
      color: 'var(--fg-muted)',
      opacity: '0',
      cursor: 'pointer',
      transition: 'opacity 120ms ease',
    },
    '.cm-md-table th:hover .cm-md-table-align': { opacity: '1' },
    '.cm-md-table-align:hover': { color: 'var(--fg-prominent)' },
    '.cm-md-table-resizer': {
      position: 'absolute',
      top: '0',
      right: '-3px',
      bottom: '0',
      width: '7px',
      zIndex: '2',
      cursor: 'col-resize',
    },
    // The last column's handle would poke past the table edge and force a scrollbar.
    '.cm-md-table th:last-child .cm-md-table-resizer': { right: '0' },
    '.cm-md-table-resizer:hover': {
      backgroundColor: 'color-mix(in srgb, var(--accent-link) 45%, transparent)',
    },
    '.cm-md-table-add-row, .cm-md-table-add-col': {
      border: '1px dashed var(--border-default)',
      borderRadius: '6px',
      background: 'transparent',
      color: 'var(--fg-muted)',
      opacity: '0',
      cursor: 'pointer',
      transition: 'opacity 120ms ease, color 120ms ease',
    },
    '.cm-md-table-add-row': { gridColumn: '1', height: '18px', marginTop: '4px' },
    '.cm-md-table-add-col': { gridColumn: '2', gridRow: '1', width: '18px', marginLeft: '4px' },
    '.cm-md-table-outer:hover .cm-md-table-add-row, .cm-md-table-outer:hover .cm-md-table-add-col': {
      opacity: '0.7',
    },
    '.cm-md-table-add-row:hover, .cm-md-table-add-col:hover': {
      opacity: '1 !important',
      color: 'var(--fg-prominent)',
    },
    // Every line gets a small gap below it — this editor renders markdown
    // source close to as-typed (not fully-reflowed HTML), so without this a
    // line the user presses Enter on runs flush against the next with no
    // visual break at all, regardless of whether a blank line separates
    // them. Headings and lines inside a cohesive block (code fence,
    // callout) override this back to 0 below — the point is space between
    // otherwise-ordinary lines, not inside a block that should read as one
    // visual unit.
    //
    // Sized to `--space-line-gap`, not the general-purpose `--space-chrome-*`
    // tokens UI chrome uses elsewhere — deliberately wide relative to the
    // tightened line-height above, so a paragraph break reads as a clearly
    // distinct jump rather than close in scale to the gap between a
    // paragraph's own wrapped rows.
    //
    // `padding`, deliberately not `margin`: CodeMirror measures each
    // `.cm-line`'s own rendered height (which includes padding but not
    // margin) to build its internal line-position map, which arrow-key
    // up/down navigation and click-to-position both read from. A margin
    // here would open a real visual gap CodeMirror doesn't know about,
    // throwing that map out of sync with the actual pixels on screen —
    // arrow-down would then land a line early or late (worse the further
    // down a long note you are, since the drift accumulates).
    '.cm-line': { paddingBottom: 'var(--space-line-gap)' },
    // Image-only line (imageWidget.ts): line-height 0 collapses the empty line
    // boxes CodeMirror's zero-width widget buffers would otherwise open above
    // and below the image; the caption sets its own line-height.
    '.cm-line.cm-md-image-line': { lineHeight: '0', paddingBottom: 'var(--space-line-gap-image)' },
    ...markdownStyles,
    ...headingNumberStyles,
  },
  { dark: true },
);
