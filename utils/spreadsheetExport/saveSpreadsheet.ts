import { Platform } from "react-native";
import { SPREADSHEET_MIME_TYPE, SPREADSHEET_UTI } from "@/constants/spreadsheetExport";
import { shareFile } from "@/utils/systemScreens";
import { cacheFileSystem } from "@/utils/spreadsheetExport/cacheFileSystem";
import { downloadCsv } from "@/utils/spreadsheetExport/downloadCsv";
import { writeSpreadsheetFile } from "@/utils/spreadsheetExport/writeSpreadsheetFile";

export async function saveSpreadsheet(fileName: string, csv: string): Promise<void> {
  if (Platform.OS === "web") {
    downloadCsv(fileName, csv);
    return;
  }
  const fs = cacheFileSystem();
  if (fs === null) {
    throw new Error("Can't save files on this device.");
  }
  const uri = await writeSpreadsheetFile(fs, fileName, csv);
  await shareFile(uri, { mimeType: SPREADSHEET_MIME_TYPE, UTI: SPREADSHEET_UTI, dialogTitle: "Export spreadsheet" });
}
