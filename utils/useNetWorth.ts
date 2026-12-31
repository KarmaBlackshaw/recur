import { useMemo } from "react";
import { useAccounts } from "@/context/AccountContext";
import { useLoans } from "@/context/LoanContext";
import { lentTotal } from "@/utils/loans/lentTotal";
import { combineNetWorth } from "@/utils/netWorth/combineNetWorth";
import type { NetWorth } from "@/types";

// Account balances plus what people still owe you (the open loan balances Home shows as "Owed to you"), minus
// what's owed on cards. Lending moves money from an account into "lent", so it no longer reads as a loss.
export function useNetWorth(): NetWorth {
  const { netWorth } = useAccounts();
  const { loans, summaries } = useLoans();

  return useMemo(() => combineNetWorth(netWorth, lentTotal(loans, summaries)), [netWorth, loans, summaries]);
}
