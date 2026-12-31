// true when splitGroupId and revertedAt are each undefined, null or a string
export function hasValidSplitFields(value: { splitGroupId?: unknown; revertedAt?: unknown }): boolean {
  const { splitGroupId, revertedAt } = value;
  return (
    (splitGroupId === undefined || splitGroupId === null || typeof splitGroupId === "string") &&
    (revertedAt === undefined || revertedAt === null || typeof revertedAt === "string")
  );
}
