import { isRecord, isString } from "@/utils/backup/guards";
import type { BackupLoanPhoto, TAllFields } from "@/utils/backup/types";

export function parseLoanPhoto(value: unknown): BackupLoanPhoto | null {
  if (!isRecord(value)) {
    return null;
  }
  const { loanId, filename, data } = value;
  if (!isString(loanId) || !isString(filename) || !isString(data)) {
    return null;
  }
  const row: TAllFields<BackupLoanPhoto> = { loanId, filename, data };
  return row;
}
