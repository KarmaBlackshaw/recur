import type { Account } from "@/types";
import type { TSourceBalance } from "@/utils/accounts/shortfallSource";

export function sourceBalances(accounts: readonly Pick<Account, "id" | "type">[], balanceOf: (id: string) => number): TSourceBalance[] {
  return accounts.filter((account) => account.type !== "credit").map((account) => ({ id: account.id, balance: balanceOf(account.id) }));
}
