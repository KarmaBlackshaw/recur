import { SPREADSHEET_EXTENSION, SPREADSHEET_FILE_PREFIX } from "@/constants/spreadsheetExport";

export function isSpreadsheetExportFile(name: string): boolean {
  return name.startsWith(SPREADSHEET_FILE_PREFIX) && name.endsWith(SPREADSHEET_EXTENSION) && !name.includes("/");
}
