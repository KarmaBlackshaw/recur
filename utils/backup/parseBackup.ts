import { BACKUP_VERSION, DAMAGED_BACKUP, NEWER_BACKUP, NOT_A_BACKUP } from "@/constants/backup";
import { isArrayOf, isInteger, isRecord, isString } from "@/utils/backup/guards";
import { parseAccount } from "@/utils/backup/rows/parseAccount";
import { parseCardBill } from "@/utils/backup/rows/parseCardBill";
import { parseExpense } from "@/utils/backup/rows/parseExpense";
import { parseLoan } from "@/utils/backup/rows/parseLoan";
import { parseLoanPhoto } from "@/utils/backup/rows/parseLoanPhoto";
import { parseLogo } from "@/utils/backup/rows/parseLogo";
import { parseMonth } from "@/utils/backup/rows/parseMonth";
import { parsePreferences } from "@/utils/backup/rows/parsePreferences";
import { parseTransaction } from "@/utils/backup/rows/parseTransaction";
import { parseTransferTemplate } from "@/utils/backup/rows/parseTransferTemplate";
import type { BackupContents } from "@/utils/backup/types";

function parseRows<T>(value: unknown, parseRow: (row: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const rows: T[] = [];
  for (const item of value) {
    const row = parseRow(item);
    if (row === null) {
      return null;
    }
    rows.push(row);
  }
  return rows;
}

export function parseBackup(content: string): BackupContents {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error(NOT_A_BACKUP);
  }
  if (!isRecord(parsed)) {
    throw new Error(NOT_A_BACKUP);
  }
  const { version } = parsed;
  if (!isInteger(version) || version < 1) {
    throw new Error(NOT_A_BACKUP);
  }
  if (version > BACKUP_VERSION) {
    throw new Error(NEWER_BACKUP);
  }

  const { categories } = parsed;
  const incomeCategories = parsed.incomeCategories ?? [];
  const expenses = parseRows(parsed.expenses, parseExpense);
  const accounts = parseRows(parsed.accounts ?? [], parseAccount);
  const transactions = parseRows(parsed.transactions ?? [], parseTransaction);
  const loans = parseRows(parsed.loans ?? [], parseLoan);
  const months = parseRows(parsed.months ?? [], parseMonth);
  const cardBills = parseRows(parsed.cardBills ?? [], parseCardBill);
  const transferTemplates = parseRows(parsed.transferTemplates ?? [], parseTransferTemplate);
  const logos = parseRows(parsed.logos ?? [], parseLogo);
  const loanPhotos = parseRows(parsed.loanPhotos ?? [], parseLoanPhoto);
  const preferences = parsePreferences(parsed.preferences ?? {});
  if (
    expenses === null ||
    accounts === null ||
    transactions === null ||
    loans === null ||
    months === null ||
    cardBills === null ||
    transferTemplates === null ||
    logos === null ||
    loanPhotos === null ||
    preferences === null ||
    !isArrayOf(categories, isString) ||
    !isArrayOf(incomeCategories, isString)
  ) {
    throw new Error(DAMAGED_BACKUP);
  }

  return {
    expenses,
    categories,
    incomeCategories,
    accounts,
    transactions,
    loans,
    months,
    cardBills,
    transferTemplates,
    preferences,
    logos,
    loanPhotos,
  };
}
