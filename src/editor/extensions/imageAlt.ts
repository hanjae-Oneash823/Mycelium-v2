/** `![alt](url)` carries an optional `|width` size suffix in the alt text —
 *  e.g. `![a photo|300](url)` — the same convention Obsidian uses, so a
 *  resize just rewrites this suffix rather than needing separate storage. */
export function parseAlt(raw: string): { alt: string; width: number | null } {
  const match = raw.match(/^(.*)\|(\d+)$/);
  if (!match) return { alt: raw, width: null };
  return { alt: match[1], width: Number(match[2]) };
}
