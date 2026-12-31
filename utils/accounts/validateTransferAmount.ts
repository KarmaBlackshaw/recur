export function validateTransferAmount(value: string): true | string {
  if (value.trim() === "") {
    return "Enter an amount";
  }
  const n = parseFloat(value);
  if (isNaN(n) || n < 0.01) {
    return "Must be ≥ 0.01";
  }
  return true;
}
