import dayjs from "dayjs";
import { SPREADSHEET_EXTENSION, SPREADSHEET_FILE_PREFIX } from "@/constants/spreadsheetExport";
import type { TExportPeriod } from "@/utils/spreadsheetExport/types";

function periodSegment(period: TExportPeriod): string {
  switch (period.kind) {
    case "month":
      return dayjs(new Date(period.year, period.month, 1)).format("YYYY-MM");
    case "year":
      return String(period.year);
    case "all":
      return "all-time";
  }
}

export function spreadsheetFileName(period: TExportPeriod): string {
  return `${SPREADSHEET_FILE_PREFIX}${periodSegment(period)}${SPREADSHEET_EXTENSION}`;
}
