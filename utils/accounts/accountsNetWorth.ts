import type { Account, NetWorth } from "@/types";
import { roundMoney } from "@/utils/netWorth/roundMoney";

export function accountsNetWorth(accounts: readonly Account[], balances: Readonly<Record<string, number>>): Omit<NetWorth, "lent"> {
  let assets = 0;
  let owed = 0;
  for (const account of accounts) {
    const balance = balances[account.id] ?? 0;
    if (account.type === "credit") {
      owed += balance;
    } else {
      assets += balance;
    }
  }
  return { assets: roundMoney(assets), owed: roundMoney(owed), net: roundMoney(assets - owed) };
}
