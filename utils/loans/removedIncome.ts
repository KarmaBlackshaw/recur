import { uniq } from "@/utils/collections";
import { joinNames } from "@/utils/joinNames";
import { round } from "@/utils/round";
import type { AccountTransaction } from "@/types";

// The Overpayment income a payment change takes out: its rounded total and the accounts it comes out of.
export function removedIncome({ removed, accountNameOf }: {
  removed: readonly AccountTransaction[];
  accountNameOf: (id: string) => string;
}): { total: number; accounts: string } {
  return {
    total: round(removed.reduce((sum, { amount }) => sum + amount, 0), 2),
    accounts: joinNames(uniq(removed.map(({ accountId }) => accountNameOf(accountId)))),
  };
}
