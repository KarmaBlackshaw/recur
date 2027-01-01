import { replaceCachedFile } from "@/utils/cache/replaceCachedFile";
import type { TCacheFileSystem } from "@/utils/cache/types";
import { isSpreadsheetExportFile } from "@/utils/spreadsheetExport/isSpreadsheetExportFile";

export async function writeSpreadsheetFile(fs: TCacheFileSystem, fileName: string, csv: string): Promise<string> {
  return replaceCachedFile(fs, isSpreadsheetExportFile, fileName, csv);
}
