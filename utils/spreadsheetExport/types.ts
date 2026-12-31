import type { ActivityEntry } from "@/components/DayGroupedExpenseList";
import type { GetPayments } from "@/utils/accounts/paymentLookup";

export type TExportPeriod =
  | { kind: "month"; year: number; month: number }
  | { kind: "year"; year: number }
  | { kind: "all" };

export type TSpreadsheetRowType =
  | "expense"
  | "cardCharge"
  | "cardBillPayment"
  | "fee"
  | "transfer"
  | "income"
  | "interest"
  | "taxWithheld"
  | "loanOut"
  | "loanRepayment";

export interface TSpreadsheetRow {
  date: Date;
  type: TSpreadsheetRowType;
  description: string;
  category: string;
  account: string;
  amount: number;
  other: string;
  source: ActivityEntry["kind"] | "fee";
}

export interface TRowContext {
  nameOf: (accountId: string) => string;
  getPayments: GetPayments;
}

export interface TCacheFileSystem {
  directory: string;
  list: (directory: string) => Promise<string[]>;
  remove: (uri: string) => Promise<void>;
  write: (uri: string, contents: string) => Promise<void>;
}

export type TExportPlan = { kind: "empty" } | { kind: "file"; fileName: string; csv: string; count: number };
