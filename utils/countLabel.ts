export function countLabel(count: number, singular: string, plural: string) {
  return `${count} ${count === 1 ? singular : plural}`;
}

// "3 payments and 1 income entry": the parts with a count above 0 in order, or null when none has one.
export function countsLabel(parts: readonly { count: number; singular: string; plural: string }[]): string | null {
  const labels = parts
    .filter(({ count }) => count > 0)
    .map(({ count, singular, plural }) => countLabel(count, singular, plural));

  if (labels.length === 0) {
    return null;
  }

  return labels.join(" and ");
}
