/** The text typed after the last `@` before the cursor, or null when the cursor isn't in a mention. */
export function mentionQueryAt(value: string, cursor: number): string | null {
  const before = value.slice(0, cursor);
  const atIndex = before.lastIndexOf('@');
  if (atIndex === -1) return null;
  const query = before.slice(atIndex + 1);
  return query.includes(' ') ? null : query;
}

/** The value with the `@query` under the cursor removed. */
export function withoutMention(value: string, cursor: number): string {
  const before = value.slice(0, cursor);
  return (before.slice(0, before.lastIndexOf('@')) + value.slice(cursor)).trimStart();
}
