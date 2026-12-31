import type { NetWorth } from "@/types";
import { roundMoney } from "@/utils/netWorth/roundMoney";

export function combineNetWorth(accountsNet: Omit<NetWorth, "lent">, lent: number): NetWorth {
  return { assets: accountsNet.assets, lent, owed: accountsNet.owed, net: roundMoney(accountsNet.net + lent) };
}
