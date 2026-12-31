import dayjs from "dayjs";

export function installmentEndMonth(
  startYear: number,
  startMonth: number,
  months: number
): { endYear: number; endMonth: number } {
  const end = dayjs(new Date(startYear, startMonth, 1)).add(months - 1, "month");
  return { endYear: end.year(), endMonth: end.month() };
}
