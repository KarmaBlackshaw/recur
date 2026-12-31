import { repaidTitle } from "@/utils/loans/repaidTitle";
import type { TRowContext, TSpreadsheetRow } from "@/utils/spreadsheetExport/types";
import type { RepaymentActivityEntry } from "@/utils/useLoanActivity";

export function repaymentRows(entry: RepaymentActivityEntry, { nameOf }: TRowContext): TSpreadsheetRow[] {
  const { repayment } = entry;
  return repayment.payments.map((payment) => ({
    date: entry.effDate,
    type: "loanRepayment",
    description: repayment.borrower ? repaidTitle(repayment.borrower) : "Loan",
    category: "",
    account: nameOf(payment.txn.accountId),
    amount: payment.txn.amount,
    other: payment.loan?.borrower ?? repayment.borrower ?? "",
    source: entry.kind,
  }));
}
