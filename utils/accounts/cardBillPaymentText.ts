export function cardBillPaymentText(owed: number): string {
  return owed > 0 ? owed.toFixed(2) : "";
}
