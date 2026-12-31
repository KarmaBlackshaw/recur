import { uniqBy } from '@/utils/collections';
import type { BackupAccount, BackupLogo } from '@/utils/backup/types';

// Only accounts new to this device get a logo written, and only when the backup says they have one.
export function selectLogosToRestore(
  accounts: readonly BackupAccount[],
  logos: readonly BackupLogo[],
  existingAccountIds: ReadonlySet<string>,
): BackupLogo[] {
  const newAccountIdsWithLogo = new Set(
    accounts
      .filter((account) => !existingAccountIds.has(account.id) && Boolean(account.logoUri))
      .map((account) => account.id),
  );
  return uniqBy(
    logos.filter((logo) => newAccountIdsWithLogo.has(logo.accountId)),
    'accountId',
  );
}
