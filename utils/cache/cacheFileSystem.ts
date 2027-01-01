import * as FileSystem from "expo-file-system/legacy";
import type { TCacheFileSystem } from "@/utils/spreadsheetExport/types";

export function cacheFileSystem(): TCacheFileSystem | null {
  const directory = FileSystem.cacheDirectory;
  if (directory === null) {
    return null;
  }
  return {
    directory,
    list: (dir) => FileSystem.readDirectoryAsync(dir),
    remove: (uri) => FileSystem.deleteAsync(uri, { idempotent: true }),
    write: (uri, contents) => FileSystem.writeAsStringAsync(uri, contents),
  };
}
