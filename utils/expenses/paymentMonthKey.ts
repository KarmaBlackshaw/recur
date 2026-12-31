export function paymentMonthKey(expenseId: string | null, cycleYear: number | null, cycleMonth: number | null): string {
  return `${expenseId}|${cycleYear ?? -1}|${cycleMonth ?? -1}`;
}
