// How many months an installment plan can be split into, from the form's month picker to its edit checks.
export const MIN_PLAN_MONTHS = 2;
export const MAX_PLAN_MONTHS = 60;

export function isPlanMonths(months: number): boolean {
  return Number.isInteger(months) && months >= MIN_PLAN_MONTHS && months <= MAX_PLAN_MONTHS;
}
