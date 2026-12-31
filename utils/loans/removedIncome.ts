import { uniq } from "@/utils/collections";
import { round } from "@/utils/round";
import type { AccountTransaction } from "@/types";

// "A", "A and B", "A, B and C".
const joinNames = (names: string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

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
