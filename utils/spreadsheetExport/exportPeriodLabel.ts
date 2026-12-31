import dayjs from "dayjs";
import type { TExportPeriod } from "@/utils/spreadsheetExport/types";

export function exportPeriodLabel(period: TExportPeriod): string {
  switch (period.kind) {
    case "month":
      return dayjs(new Date(period.year, period.month, 1)).format("MMMM YYYY");
    case "year":
      return String(period.year);
    case "all":
      return "all time";
  }
}
