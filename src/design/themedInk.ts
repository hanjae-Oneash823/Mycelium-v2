/** A picked or fixed color made readable on the current theme: light mode caps its lightness, dark mode
 *  leaves it unchanged (`--ink-lightness-cap`, tokens.css). CSS only — a canvas can't read it. */
export function themedInk(color: string): string {
  return `oklch(from ${color} min(l, var(--ink-lightness-cap)) c h)`;
}
