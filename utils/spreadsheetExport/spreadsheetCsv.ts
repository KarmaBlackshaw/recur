import { SPREADSHEET_COLUMNS, SPREADSHEET_ROW_TYPE_LABEL } from "@/constants/spreadsheetExport";
import { csvField } from "@/utils/spreadsheetExport/csvField";
import { formatCsvAmount } from "@/utils/spreadsheetExport/formatCsvAmount";
import { formatCsvDate } from "@/utils/spreadsheetExport/formatCsvDate";
import { neutralizeFormula } from "@/utils/spreadsheetExport/neutralizeFormula";
import type { TSpreadsheetRow } from "@/utils/spreadsheetExport/types";

const BOM = "\uFEFF";
const LINE_END = "\r\n";

function textCell(text: string): string {
  return csvField(neutralizeFormula(text));
}

function rowLine(row: TSpreadsheetRow): string {
  const cells = [
    formatCsvDate(row.date),
    textCell(SPREADSHEET_ROW_TYPE_LABEL[row.type]),
    textCell(row.description),
    textCell(row.category),
    textCell(row.account),
    formatCsvAmount(row.amount),
    textCell(row.other),
  ];
  return cells.join(",") + LINE_END;
}

export function spreadsheetCsv(rows: readonly TSpreadsheetRow[]): string {
  const header = SPREADSHEET_COLUMNS.map(csvField).join(",") + LINE_END;
  return BOM + header + rows.map(rowLine).join("");
}
