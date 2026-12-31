import { isInPeriod } from "@/utils/dateHelpers";
import type { TExportPeriod } from "@/utils/spreadsheetExport/types";

export function exportWindow(period: TExportPeriod): (date: Date) => boolean {
  switch (period.kind) {
    case "month":
      return (date) => isInPeriod(date, period.year, period.month, "month");
    case "year":
      return (date) => isInPeriod(date, period.year, 0, "year");
    case "all":
      return () => true;
  }
}
