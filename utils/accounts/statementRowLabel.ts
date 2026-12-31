import dayjs from "dayjs";
import { TRANSACTION_KIND_LABEL, type AccountTransaction, type Expense } from "@/types";
import { expenseTitle } from "@/utils/expenseHelpers";
import { installmentCycleIndex } from "@/utils/expenses/installments/installmentCycleIndex";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";

interface StatementRowLabel {
  title: string;
  meta?: string;
}

const joinMeta = (parts: Array<string | null | undefined>) => parts.filter(Boolean).join(" · ") || undefined;

// "4 of 12"; a payoff row covers the rest of the plan: "5 to 12 of 12 · paid off early".
function installmentPosition(txn: AccountTransaction, expense: Expense, isPayoff: boolean): string | undefined {
  if (!isInstallment(expense) || txn.cycleYear == null || txn.cycleMonth == null) {
    return undefined;
  }
  const index = installmentCycleIndex(expense, txn.cycleYear, txn.cycleMonth);
  if (index === null) {
    return undefined;
  }
  const number = index + 1;
  const total = expense.installmentMonths;
  if (!isPayoff) {
    return `${number} of ${total}`;
  }
  return number < total ? `${number} to ${total} of ${total} · paid off early` : `${number} of ${total} · paid off early`;
}

function rowLabel(
  txn: AccountTransaction,
  { expense, isBillPayment, isPayoff }: { expense?: Expense; isBillPayment: boolean; isPayoff: boolean }
): StatementRowLabel {
  if (txn.kind === "payment" && expense !== undefined) {
    const position = installmentPosition(txn, expense, isPayoff);
    // The payoff row carries no category: its meta is the plan range alone.
    return { title: expenseTitle(expense), meta: isPayoff && position !== undefined ? position : joinMeta([txn.category, position]) };
  }
  if (isBillPayment && (txn.kind === "transfer" || txn.kind === "fee")) {
    return {
      title: txn.kind === "fee" ? "Bill payment fee" : "Bill payment",
      meta:
        txn.cycleYear != null && txn.cycleMonth != null
          ? `Paid ${dayjs(new Date(txn.cycleYear, txn.cycleMonth, 1)).format("MMMM")} bill`
          : undefined,
    };
  }
  return { title: TRANSACTION_KIND_LABEL[txn.kind], meta: joinMeta([txn.category, txn.note]) };
}

// Statement-mode title and meta for a card ledger row. A reversal row reads as its original, like TransactionRow.
export function statementRowLabel(
  txn: AccountTransaction,
  a: {
    expense?: Expense;
    isBillPayment: boolean;
    isPayoff: boolean;
    isReversal: boolean;
    original?: AccountTransaction;
  }
): StatementRowLabel {
  if (!a.isReversal) {
    return rowLabel(txn, a);
  }
  if (a.original === undefined) {
    return { title: TRANSACTION_KIND_LABEL.reversal };
  }
  const { title, meta } = rowLabel(a.original, a);
  return { title: `Reversal: ${title}`, meta };
}
