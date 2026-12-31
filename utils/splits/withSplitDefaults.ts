// Backups from before splits carry no split fields; default them to null so the row matches the current shape.
export function withSplitDefaults<T extends { splitGroupId?: string | null; revertedAt?: string | null }>(
  row: T
): T & { splitGroupId: string | null; revertedAt: string | null } {
  return { ...row, splitGroupId: row.splitGroupId ?? null, revertedAt: row.revertedAt ?? null };
}
