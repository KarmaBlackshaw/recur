import type { TNetWorthPoint, TNetWorthRange } from "@/types";

const MONTH_INITIALS = "JFMAMJJASOND";
const QUARTER_MONTHS = new Set([4, 7, 10]);

function parseMonthKey(key: string): { year: number; yearLabel: string; month: number } {
  const [yearLabel, monthPart] = key.split("-");
  return {
    year: Number.parseInt(yearLabel, 10),
    yearLabel,
    month: Number.parseInt(monthPart, 10),
  };
}

export function netWorthTicks(
  window: readonly Pick<TNetWorthPoint, "key">[],
  range: TNetWorthRange
): (string | undefined)[] {
  const parsed = window.map(({ key }) => parseMonthKey(key));

  if (range !== "all" || parsed.length <= 12) {
    return parsed.map(({ month }) => MONTH_INITIALS[month - 1]);
  }

  if (parsed.length <= 48) {
    return parsed.map(({ yearLabel, month }) => {
      if (month === 1) {
        return yearLabel;
      }
      if (QUARTER_MONTHS.has(month)) {
        return MONTH_INITIALS[month - 1];
      }
      return undefined;
    });
  }

  const firstJanuaryYear = parsed.find(({ month }) => month === 1)?.year;
  const step = Math.max(1, Math.ceil((parsed.length - 1) / 120));
  return parsed.map(({ year, yearLabel, month }) => {
    if (month === 1 && firstJanuaryYear != null && (year - firstJanuaryYear) % step === 0) {
      return yearLabel;
    }
    return undefined;
  });
}
