export function validateStatementAmount(value: string): true | string {
  const trimmed = value.trim();
  if (!trimmed) {
    return "Enter the statement amount";
  }
  const amount = parseFloat(trimmed);
  if (!Number.isFinite(amount) || amount < 0) {
    return "Must be ≥ 0";
  }
  return true;
}
