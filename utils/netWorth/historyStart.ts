import dayjs from "dayjs";
import type { Account, AccountTransaction } from "@/types";

export function historyStart(accounts: readonly Account[], ledger: readonly AccountTransaction[]): Date | null {
  if (accounts.length === 0) {
    return null;
  }
  const existing = new Set<string>();
  let earliest = Infinity;
  for (const account of accounts) {
    existing.add(account.id);
    earliest = Math.min(earliest, dayjs(account.createdAt).valueOf());
  }
  for (const row of ledger) {
    if (existing.has(row.accountId)) {
      earliest = Math.min(earliest, dayjs(row.createdAt).valueOf());
    }
  }
  return dayjs(earliest).startOf("month").toDate();
}
