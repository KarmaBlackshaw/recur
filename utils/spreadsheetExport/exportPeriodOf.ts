import dayjs from "dayjs";
import type { TExportPeriod } from "@/utils/spreadsheetExport/types";

export function exportPeriodOf(kind: TExportPeriod["kind"], monthIso: string, year: number): TExportPeriod {
  switch (kind) {
    case "month": {
      const month = dayjs(monthIso);
      return { kind: "month", year: month.year(), month: month.month() };
    }
    case "year":
      return { kind: "year", year };
    case "all":
      return { kind: "all" };
  }
}
