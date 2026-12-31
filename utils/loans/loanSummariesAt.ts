import dayjs from "dayjs";
import type { AccountTransaction, Loan, TDayCheckpoint } from "@/types";
import { summarizeLoan, type TLoanSummary } from "@/utils/loans/summarizeLoan";

interface TDatedPayment {
  txn: AccountTransaction;
  at: number;
  reversedAt: number | null;
}

interface TLoanMemo {
  key: string;
  summary: TLoanSummary<AccountTransaction>;
}

export function loanSummariesAt({ loans, ledger, checkpoints }: {
  loans: Loan[];
  ledger: AccountTransaction[];
  checkpoints: TDayCheckpoint[];
}): Record<string, TLoanSummary<AccountTransaction>>[] {
  const loanRows = ledger.filter((t) => t.loanId != null);
  const reversedAtById = new Map<string, number>();
  for (const t of loanRows) {
    if (t.kind === "reversal" && t.reversesId != null) {
      reversedAtById.set(t.reversesId, dayjs(t.createdAt).valueOf());
    }
  }

  const paymentsByLoan = new Map<string, TDatedPayment[]>();
  for (const txn of loanRows) {
    if (txn.kind !== "loan_in" || txn.loanId == null) {
      continue;
    }
    const dated = { txn, at: dayjs(txn.createdAt).valueOf(), reversedAt: reversedAtById.get(txn.id) ?? null };
    const list = paymentsByLoan.get(txn.loanId);
    if (list == null) {
      paymentsByLoan.set(txn.loanId, [dated]);
    } else {
      list.push(dated);
    }
  }
  for (const list of paymentsByLoan.values()) {
    list.sort((a, b) => a.at - b.at);
  }

  const spans = loans.map((loan) => ({
    loan,
    lentAt: dayjs(loan.lentAt).valueOf(),
    revertedAt: loan.revertedAt == null ? null : dayjs(loan.revertedAt).valueOf(),
    payments: paymentsByLoan.get(loan.id) ?? [],
    isMonthly: loan.interest.type.startsWith("monthly"),
  }));

  // Fixed, percent-once and no-interest loans never read `today`, and a monthly loop stops at a settled balance, so
  // the same payments give the same summary at every later checkpoint.
  const memo = new Map<string, TLoanMemo>();

  return checkpoints.map(({ at, day }) => {
    const result: Record<string, TLoanSummary<AccountTransaction>> = {};
    for (const { loan, lentAt, revertedAt, payments, isMonthly } of spans) {
      if (lentAt > at || (revertedAt != null && revertedAt <= at)) {
        continue;
      }
      const inEffect = payments
        .filter((p) => p.at <= at && (p.reversedAt == null || p.reversedAt > at))
        .map((p) => p.txn);
      const key = inEffect.map((t) => t.id).join(",");
      const previous = memo.get(loan.id);
      if (previous != null && previous.key === key && (!isMonthly || previous.summary.isSettled)) {
        result[loan.id] = previous.summary;
        continue;
      }
      const summary = summarizeLoan({ loan, payments: inEffect, today: day });
      memo.set(loan.id, { key, summary });
      result[loan.id] = summary;
    }
    return result;
  });
}
