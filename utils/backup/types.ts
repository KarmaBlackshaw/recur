import type {
  Account,
  AccountTransaction,
  CardBillOverride,
  Expense,
  Loan,
  MonthStatus,
  TransferTemplate,
} from "@/types";

export interface BackupLogo {
  accountId: string;
  filename: string;
  data: string; // base64 file contents
}

export interface BackupLoanPhoto {
  loanId: string;
  filename: string;
  data: string; // base64 file contents
}

// Every key of T, optional ones included: a row parser that forgets a field fails tsc (TS2741)
// instead of silently dropping it on restore.
export type TAllFields<T> = { [K in keyof Required<T>]: T[K] };

export type BackupAccount = Omit<Account, "bank"> & { bank: string | null };

export interface BackupFile {
  version: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13;
  exportedAt: string;
  expenses: Expense[];
  categories: string[];
  incomeCategories?: string[];
  accounts?: BackupAccount[];
  transactions?: AccountTransaction[];
  months?: MonthStatus[];
  cardBills?: CardBillOverride[];
  loans?: Loan[];
  transferTemplates?: TransferTemplate[];
  preferences?: Record<string, string>;
  logos?: BackupLogo[];
  loanPhotos?: BackupLoanPhoto[];
}

export type BackupContents = Required<Omit<BackupFile, "version" | "exportedAt">>;
