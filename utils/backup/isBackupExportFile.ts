import { BACKUP_EXTENSION, BACKUP_FILE_PREFIX } from "@/constants/backup";

export function isBackupExportFile(name: string): boolean {
  return name.startsWith(BACKUP_FILE_PREFIX) && name.endsWith(BACKUP_EXTENSION) && !name.includes("/");
}
