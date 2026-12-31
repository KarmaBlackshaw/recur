import type { Account, AccountType } from "@/types";

export function accountTypeIn(accounts: Account[], accountId: string | null | undefined): AccountType | undefined {
  return accounts.find((a) => a.id === accountId)?.type;
}
