import { useMemo } from "react";
import { useAccounts } from "@/context/AccountContext";
import { useExpenses } from "@/context/ExpenseContext";
import { useLoans } from "@/context/LoanContext";
import { buildSpreadsheetRows } from "@/utils/spreadsheetExport/buildSpreadsheetRows";
import { exportWindow } from "@/utils/spreadsheetExport/exportWindow";
import type { TExportPeriod, TSpreadsheetRow } from "@/utils/spreadsheetExport/types";
import { useActivityFeed } from "@/utils/useActivityFeed";

export function useSpreadsheetRows(period: TExportPeriod): { rows: TSpreadsheetRow[]; isLoading: boolean } {
  const feed = useActivityFeed();
  const { transactions, nameOf, isLoading: isAccountsLoading } = useAccounts();
  const { loading: isExpensesLoading } = useExpenses();
  const { isLoading: isLoansLoading } = useLoans();

  const rows = useMemo(
    () => buildSpreadsheetRows({ feed, transactions, nameOf, isIn: exportWindow(period) }),
    [feed, transactions, nameOf, period]
  );

  return { rows, isLoading: isAccountsLoading || isExpensesLoading || isLoansLoading };
}
