import { useMemo } from "react";
import { useAccounts } from "@/context/AccountContext";
import { useLoans } from "@/context/LoanContext";
import { netWorthHistory } from "@/utils/netWorth/netWorthHistory";
import { useNetWorth } from "@/utils/useNetWorth";
import type { TNetWorthPoint } from "@/types";

// Month-end net worth from the first month on record to today. Empty while either context is loading.
export function useNetWorthHistory(): { points: TNetWorthPoint[]; isLoading: boolean } {
  const { accounts, ledger, billOverrides, isLoading: isAccountsLoading } = useAccounts();
  const { allLoans, today, isLoading: isLoansLoading } = useLoans();
  const todayNetWorth = useNetWorth();
  const isLoading = isAccountsLoading || isLoansLoading;

  const points = useMemo(
    () => (isLoading ? [] : netWorthHistory({ accounts, ledger, billOverrides, loans: allLoans, today, todayNetWorth })),
    [isLoading, accounts, ledger, billOverrides, allLoans, today, todayNetWorth]
  );

  return { points, isLoading };
}
