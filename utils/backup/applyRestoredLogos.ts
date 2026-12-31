import type { BackupAccount } from '@/utils/backup/types';

// Existing accounts pass through untouched. A new account takes the file name it was restored under, or null
// when no logo file was written for it, so it never points at a file missing from this device.
export function applyRestoredLogos(
  accounts: readonly BackupAccount[],
  existingAccountIds: ReadonlySet<string>,
  restoredLogoUris: ReadonlyMap<string, string>,
): BackupAccount[] {
  return accounts.map((account) => {
    if (existingAccountIds.has(account.id)) {
      return account;
    }
    return { ...account, logoUri: restoredLogoUris.get(account.id) ?? null };
  });
}
