import { isSpreadsheetExportFile } from "@/utils/spreadsheetExport/isSpreadsheetExportFile";
import type { TCacheFileSystem } from "@/utils/spreadsheetExport/types";

export async function writeSpreadsheetFile(fs: TCacheFileSystem, fileName: string, csv: string): Promise<string> {
  const names = await fs.list(fs.directory);
  for (const name of names.filter(isSpreadsheetExportFile)) {
    await fs.remove(`${fs.directory}${name}`);
  }
  const uri = `${fs.directory}${fileName}`;
  await fs.write(uri, csv);
  return uri;
}
