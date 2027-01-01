import * as FileSystem from 'expo-file-system/legacy';
import { pickDocument, shareFile } from '@/utils/systemScreens';

import { getAll as getAllExpenses, insertWithId as insertExpenseWithId } from '@/db/expenses';
import { getAll as getAllCategories, insertCategory } from '@/db/categories';
import { getAll as getAllAccounts, insertWithId as insertAccountWithId } from '@/db/accounts';
import {
  getAll as getAllTransactions,
  getPaymentMonthKeys,
  insertWithId as insertTransactionWithId,
} from '@/db/accountTransactions';
import { getAll as getAllMonths, getMonthKeys, insertOrIgnore as insertMonth } from '@/db/expenseMonths';
import { getAll as getAllCardBills, insertOrIgnore as insertCardBill } from '@/db/cardBills';
import { getAll as getAllLoans, insertWithId as insertLoanWithId } from '@/db/loans';
import { getAll as getAllTransferTemplates, insertOrIgnore as insertTransferTemplate } from '@/db/transferTemplates';
import { getPreference, setPreference } from '@/db/preferences';
import { backfillHistory, getDB } from '@/db/schema';
import { withWriteTransaction } from '@/db/withWriteTransaction';
import { CASH_ACCOUNT_ID } from '@/constants/accounts';
import { BACKUP_EXTENSION, BACKUP_FILE_PREFIX, BACKUP_PREFERENCE_KEYS, BACKUP_VERSION } from '@/constants/backup';
import { PREF_LAST_BACKUP_AT } from '@/constants/preferences';
import { LOGO_DIR } from '@/utils/accountLogo/logoDir';
import { resolveAccountLogo } from '@/utils/accountLogo/resolveAccountLogo';
import { cacheFileSystem } from '@/utils/cache/cacheFileSystem';
import { replaceCachedFile } from '@/utils/cache/replaceCachedFile';
import { newLoanPhotoPath } from '@/utils/loanPhotos/newLoanPhotoPath';
import { resolveLoanPhoto } from '@/utils/loanPhotos/resolveLoanPhoto';
import { applyRestoredLogos } from '@/utils/backup/applyRestoredLogos';
import { isString } from '@/utils/backup/guards';
import { isBackupExportFile } from '@/utils/backup/isBackupExportFile';
import { parseBackup } from '@/utils/backup/parseBackup';
import { planBillMonthRestore } from '@/utils/backup/planBillMonthRestore';
import { selectLogosToRestore } from '@/utils/backup/selectLogosToRestore';
import type { Account, Loan } from '@/types';
import type { BackupAccount, BackupFile, BackupLoanPhoto, BackupLogo } from '@/utils/backup/types';

export interface ImportSummary {
  added: {
    expenses: number;
    accounts: number;
    loans: number;
    transactions: number;
    categories: number;
    months: number;
    cardBills: number;
    transferTemplates: number;
    preferences: number;
  };
  alreadyHere: number; // rows that already existed (INSERT OR IGNORE no-op)
  unlinked: number; // transactions/months/bills skipped because their account or expense is missing
}

type TRestoredRowKind = 'expenses' | 'accounts' | 'loans' | 'transactions' | 'months' | 'cardBills' | 'transferTemplates';

async function readPreferences(): Promise<Record<string, string>> {
  const preferences: Record<string, string> = {};
  for (const key of BACKUP_PREFERENCE_KEYS) {
    const value = await getPreference(key);
    if (value !== null) {
      preferences[key] = value;
    }
  }
  return preferences;
}

async function readLogos(accounts: Account[]): Promise<BackupLogo[]> {
  const logos: BackupLogo[] = [];
  for (const account of accounts) {
    if (!account.logoUri) {
      continue;
    }
    try {
      const data = await FileSystem.readAsStringAsync(resolveAccountLogo(account.logoUri), {
        encoding: FileSystem.EncodingType.Base64,
      });
      logos.push({ accountId: account.id, filename: account.logoUri.split('/').pop() ?? account.logoUri, data });
    } catch {
      // The logo file is gone or unreadable: the account is still exported, just without its picture.
    }
  }
  return logos;
}

// Keeps the logo's own extension when it looks like one, so a restored file name can't point outside LOGO_DIR.
function logoExtension(filename: string): string {
  return /\.([A-Za-z0-9]{1,5})$/.exec(filename)?.[1] ?? 'jpg';
}

// Logos are files, so they can't join the database transaction: accounts new to this device get theirs written
// first, under a fresh name. Every path goes into `written` before it is written, so a failed import can delete
// them all again.
async function restoreLogos(
  accounts: readonly BackupAccount[],
  logos: readonly BackupLogo[],
  existingAccountIds: ReadonlySet<string>,
  written: string[],
): Promise<BackupAccount[]> {
  const pending = selectLogosToRestore(accounts, logos, existingAccountIds);
  const logoUris = new Map<string, string>();
  if (pending.length > 0) {
    await FileSystem.makeDirectoryAsync(LOGO_DIR, { intermediates: true });
  }
  for (const logo of pending) {
    const filename = `${Date.now()}-${Math.random().toString(36).slice(2)}.${logoExtension(logo.filename)}`;
    const path = `${LOGO_DIR}${filename}`;
    written.push(path);
    await FileSystem.writeAsStringAsync(path, logo.data, { encoding: FileSystem.EncodingType.Base64 });
    logoUris.set(logo.accountId, filename);
  }
  return applyRestoredLogos(accounts, existingAccountIds, logoUris);
}

async function readLoanPhotos(loans: Loan[]): Promise<BackupLoanPhoto[]> {
  const photos: BackupLoanPhoto[] = [];
  for (const loan of loans) {
    for (const filename of loan.photos) {
      try {
        const data = await FileSystem.readAsStringAsync(resolveLoanPhoto(filename), {
          encoding: FileSystem.EncodingType.Base64,
        });
        photos.push({ loanId: loan.id, filename, data });
      } catch {
        // The photo file is gone or unreadable: the loan is still exported, just without it.
      }
    }
  }
  return photos;
}

// Like logos: only loans new to this device get their photos, written first under fresh names and tracked in
// `written` so a failed import can delete them. A photo the backup has no file for is dropped from its loan.
async function restoreLoanPhotos(
  loans: Loan[],
  photos: BackupLoanPhoto[],
  existingLoanIds: Set<string>,
  written: string[],
): Promise<Loan[]> {
  const restored: Loan[] = [];
  for (const loan of loans) {
    if (existingLoanIds.has(loan.id)) {
      restored.push(loan);
      continue;
    }
    const names: string[] = [];
    for (const filename of loan.photos) {
      const photo = photos.find((p) => p.loanId === loan.id && p.filename === filename);
      if (!photo) {
        continue;
      }
      const { name, path } = await newLoanPhotoPath(photo.filename);
      written.push(path);
      await FileSystem.writeAsStringAsync(path, photo.data, { encoding: FileSystem.EncodingType.Base64 });
      names.push(name);
    }
    restored.push({ ...loan, photos: names });
  }
  return restored;
}

async function deleteFiles(paths: string[]): Promise<void> {
  await Promise.all(paths.map((path) => FileSystem.deleteAsync(path, { idempotent: true })));
}

function tally(summary: ImportSummary, kind: TRestoredRowKind, changes: number): void {
  summary.added[kind] += changes;
  summary.alreadyHere += 1 - changes;
}

export async function exportBackup(): Promise<void> {
  const fs = cacheFileSystem();
  if (fs === null) {
    throw new Error("Can't save files on this device.");
  }
  const expenses = await getAllExpenses();
  const categories = await getAllCategories();
  const incomeCategories = await getAllCategories('income');
  const accounts = await getAllAccounts();
  const transactions = await getAllTransactions();
  const months = await getAllMonths();
  const cardBills = await getAllCardBills();
  const loans = await getAllLoans();
  const transferTemplates = await getAllTransferTemplates();
  const preferences = await readPreferences();
  const logos = await readLogos(accounts);
  const loanPhotos = await readLoanPhotos(loans);

  const backup: BackupFile = {
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    expenses,
    categories,
    incomeCategories,
    accounts,
    transactions,
    months,
    cardBills,
    loans,
    transferTemplates,
    preferences,
    logos,
    loanPhotos,
  };

  const dateSlug = new Date().toISOString().slice(0, 10);
  const fileName = `${BACKUP_FILE_PREFIX}${dateSlug}${BACKUP_EXTENSION}`;

  const uri = await replaceCachedFile(fs, isBackupExportFile, fileName, JSON.stringify(backup, null, 2));

  await shareFile(uri, {
    mimeType: 'application/json',
    dialogTitle: 'Export Recur Backup',
  });
  // The share sheet can't tell whether the file was saved anywhere, so closing it counts as a backup.
  await setPreference(PREF_LAST_BACKUP_AT, new Date().toISOString());
}

// Merges a backup into this device, all or nothing: every row goes in through one transaction, and anything
// that throws rolls it back and deletes the logos and loan photos it wrote. Rows already here are kept as they are,
// and a bill-month the device already holds keeps its own month row and payments (see the payments/months block).
export async function importBackup(): Promise<ImportSummary | null> {
  const result = await pickDocument({
    type: 'application/json',
    copyToCacheDirectory: true,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const content = await FileSystem.readAsStringAsync(result.assets[0].uri);
  const backup = parseBackup(content);

  const [existingExpenses, existingCategories, existingIncomeCategories, existingAccounts, existingTemplates, existingLoans] =
    await Promise.all([
      getAllExpenses(),
      getAllCategories(),
      getAllCategories('income'),
      getAllAccounts(),
      getAllTransferTemplates(),
      getAllLoans(),
    ]);
  const existingCategorySet = new Set(existingCategories);
  // Template names are unique, ignoring case, like the template form enforces.
  const takenTemplateNames = new Set(existingTemplates.map((t) => t.name.trim().toLowerCase()));
  const existingIncomeCategorySet = new Set(existingIncomeCategories);
  const existingAccountIds = new Set(existingAccounts.map((a) => a.id));
  const knownAccountIds = new Set([...existingAccountIds, ...backup.accounts.map((a) => a.id)]);
  const knownExpenseIds = new Set([...existingExpenses.map((e) => e.id), ...backup.expenses.map((e) => e.id)]);
  // Read before the import: a stale entry can only make a backup payment skip, never deduct extra.
  const localExpenseIds = new Set(existingExpenses.map((e) => e.id));

  const summary: ImportSummary = {
    added: {
      expenses: 0,
      accounts: 0,
      loans: 0,
      transactions: 0,
      categories: 0,
      months: 0,
      cardBills: 0,
      transferTemplates: 0,
      preferences: 0,
    },
    alreadyHere: 0,
    unlinked: 0,
  };
  const writtenFiles: string[] = [];

  try {
    const accounts = await restoreLogos(backup.accounts, backup.logos, existingAccountIds, writtenFiles);
    const existingLoanIds = new Set(existingLoans.map((l) => l.id));
    const loans = await restoreLoanPhotos(backup.loans, backup.loanPhotos, existingLoanIds, writtenFiles);

    const db = await getDB();
    await withWriteTransaction(db, async (txn) => {
      for (const name of backup.categories) {
        if (!existingCategorySet.has(name)) {
          summary.added.categories += await insertCategory(name, 'expense', txn);
        }
      }
      for (const name of backup.incomeCategories) {
        if (!existingIncomeCategorySet.has(name)) {
          summary.added.categories += await insertCategory(name, 'income', txn);
        }
      }
      for (const expense of backup.expenses) {
        tally(summary, 'expenses', await insertExpenseWithId(expense, txn));
      }
      for (const account of accounts) {
        const changes = await insertAccountWithId(account, txn);
        // Every device has the built-in Cash account, so finding it isn't worth reporting.
        if (account.id !== CASH_ACCOUNT_ID) {
          tally(summary, 'accounts', changes);
        }
      }
      for (const loan of loans) {
        tally(summary, 'loans', await insertLoanWithId(loan, txn));
      }
      // The device keeps its own state per bill-month: a backup month row is skipped only when the device has a month
      // row for it; a backup payment is skipped when the device has a month row or a live payment for it, or when its
      // expense is already here and the backup month row isn't coming with it (a one-off already here never takes
      // backup payments). A part-paid month is never topped up and a local payment is never overwritten. A bill-month
      // the device doesn't hold comes in whole: all its payments, the reversals of the ones inserted, and its month row.
      const localMonthKeys = await getMonthKeys(txn);
      const localPaymentKeys = await getPaymentMonthKeys(txn);
      const plan = planBillMonthRestore({
        transactions: backup.transactions,
        months: backup.months,
        localMonthKeys,
        localPaymentKeys,
        localExpenseIds,
      });
      // Counted as already here even when the device never held that payment row (its bill is here): cosmetic only.
      for (const transaction of plan.skippedTransactions) {
        if (knownAccountIds.has(transaction.accountId)) {
          tally(summary, 'transactions', 0);
        } else {
          summary.unlinked++;
        }
      }
      const insertedIds = new Set<string>();
      for (const transaction of plan.transactions.filter((t) => t.kind !== 'reversal')) {
        if (knownAccountIds.has(transaction.accountId)) {
          const changes = await insertTransactionWithId(transaction, txn);
          if (changes > 0) {
            insertedIds.add(transaction.id);
          }
          tally(summary, 'transactions', changes);
        } else {
          summary.unlinked++;
        }
      }
      // A reversal restores only with the original this import just added, after all of them (it can be dated
      // earlier): an original already on this device keeps its own history.
      for (const reversal of plan.transactions.filter((t) => t.kind === 'reversal')) {
        if (knownAccountIds.has(reversal.accountId)) {
          const isOriginalInserted = reversal.reversesId != null && insertedIds.has(reversal.reversesId);
          const changes = isOriginalInserted ? await insertTransactionWithId(reversal, txn) : 0;
          tally(summary, 'transactions', changes);
        } else {
          summary.unlinked++;
        }
      }
      for (const month of plan.skippedMonths) {
        if (knownExpenseIds.has(month.expenseId)) {
          tally(summary, 'months', 0);
        } else {
          summary.unlinked++;
        }
      }
      for (const month of plan.months) {
        if (knownExpenseIds.has(month.expenseId)) {
          tally(summary, 'months', await insertMonth(month, txn));
        } else {
          summary.unlinked++;
        }
      }
      for (const bill of backup.cardBills) {
        if (knownAccountIds.has(bill.accountId)) {
          tally(summary, 'cardBills', await insertCardBill(bill, txn));
        } else {
          summary.unlinked++;
        }
      }
      // A template whose account is gone still restores: picking it just asks for that account again. One whose
      // name is already taken counts as already here.
      for (const template of backup.transferTemplates) {
        const nameKey = template.name.trim().toLowerCase();
        const changes = takenTemplateNames.has(nameKey) ? 0 : await insertTransferTemplate(template, txn);
        if (changes > 0) {
          takenTemplateNames.add(nameKey);
        }
        tally(summary, 'transferTemplates', changes);
      }
      // Settings only fill gaps: anything already set on this device wins.
      for (const key of BACKUP_PREFERENCE_KEYS) {
        const value = backup.preferences[key];
        if (value !== undefined && (await getPreference(key, txn)) === null) {
          await setPreference(key, value, txn);
          summary.added.preferences++;
        }
      }

      // Bring older backups up to the current model the same way an app update does.
      await backfillHistory(txn);
    });
  } catch (error) {
    try {
      await deleteFiles(writtenFiles);
    } catch (cleanupError) {
      console.error('Removing restored files failed', cleanupError);
    }
    throw error;
  }

  return summary;
}

const SUMMARY_KINDS: [kind: 'expenses' | 'accounts' | 'loans' | 'transactions' | 'transferTemplates', noun: string][] = [
  ['expenses', 'expense'],
  ['accounts', 'account'],
  ['loans', 'loan'],
  ['transactions', 'transaction'],
  ['transferTemplates', 'transfer template'],
];

function countOf(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function joinWithAnd(parts: string[]): string {
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts.join('');
}

// "Added 12 expenses, 2 accounts, 3 loans and 45 transactions. 5 were already here."
export function formatImportSummary({ added, alreadyHere, unlinked }: ImportSummary): string {
  const sentences: string[] = [];
  const nothingAdded = Object.values(added).every((count) => count === 0);

  if (nothingAdded && unlinked === 0) {
    return 'Nothing new to add. Everything in this backup is already here.';
  }
  if (nothingAdded) {
    sentences.push('Nothing new to add.');
  }

  const records = SUMMARY_KINDS.filter(([kind]) => added[kind] > 0).map(([kind, noun]) => countOf(added[kind], noun));
  if (records.length > 0) {
    sentences.push(`Added ${joinWithAnd(records)}.`);
  } else {
    // Only smaller pieces were new, e.g. paid months of expenses that were already here.
    const details = [
      added.categories > 0 ? countOf(added.categories, 'category', 'categories') : null,
      added.months > 0 || added.cardBills > 0 ? 'missing history' : null,
    ].filter(isString);
    if (details.length > 0) {
      sentences.push(`Added ${joinWithAnd(details)}.`);
    }
  }
  if (added.preferences > 0) {
    sentences.push('Your settings were restored.');
  }
  if (alreadyHere > 0) {
    sentences.push(`${alreadyHere} ${alreadyHere === 1 ? 'was' : 'were'} already here.`);
  }
  if (unlinked > 0) {
    sentences.push(
      unlinked === 1
        ? '1 was skipped because its account or expense is missing.'
        : `${unlinked} were skipped because their account or expense is missing.`,
    );
  }
  return sentences.join(' ');
}
