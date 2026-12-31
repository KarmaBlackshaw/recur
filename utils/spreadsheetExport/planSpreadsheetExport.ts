import { spreadsheetCsv } from "@/utils/spreadsheetExport/spreadsheetCsv";
import { spreadsheetFileName } from "@/utils/spreadsheetExport/spreadsheetFileName";
import type { TExportPeriod, TExportPlan, TSpreadsheetRow } from "@/utils/spreadsheetExport/types";

export function planSpreadsheetExport(rows: readonly TSpreadsheetRow[], period: TExportPeriod): TExportPlan {
  if (rows.length === 0) {
    return { kind: "empty" };
  }
  return { kind: "file", fileName: spreadsheetFileName(period), csv: spreadsheetCsv(rows), count: rows.length };
}
