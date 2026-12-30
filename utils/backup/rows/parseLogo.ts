import { isRecord, isString } from "@/utils/backup/guards";
import type { BackupLogo, TAllFields } from "@/utils/backup/types";

export function parseLogo(value: unknown): BackupLogo | null {
  if (!isRecord(value)) {
    return null;
  }
  const { accountId, filename, data } = value;
  if (!isString(accountId) || !isString(filename) || !isString(data)) {
    return null;
  }
  const row: TAllFields<BackupLogo> = { accountId, filename, data };
  return row;
}
