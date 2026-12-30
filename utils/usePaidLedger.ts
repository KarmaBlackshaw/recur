import { useMemo } from "react";
import dayjs from "dayjs";
import { groupBy, keyBy, orderBy } from "@/utils/collections";
import { useExpenses } from "@/context/ExpenseContext";
import { useAccounts } from "@/context/AccountContext";
import { useLoans } from "@/context/LoanContext";
import { netInterest } from "@/utils/accounts/netInterest";
import { effectivePaidDate } from "@/utils/dateHelpers";
import { monthKey } from "@/utils/monthKey";
import type { Account, AccountTransaction, Expense, Loan } from "@/types";

export interface PaidEntry {
  kind: "expense";
  key: string;
  expense: Expense;
  refDate: Date; // the cycle's due month — drives ExpenseCard amount resolution + edit nav
  effDate: Date; // when it counts (pay date) — drives grouping/window/sort
  amount: number;
  isCard: boolean;
  paidTxn?: AccountTransaction;
}

export interface BillPaymentEntry {
  kind: "billPayment";
  key: string;
  payment: AccountTransaction;
  account: Account;
  sourceName: string | undefined;
  effDate: Date;
  amount: number;
  fee: number;
}

export interface IncomeEntry {
  kind: "income";
  key: string;
  income: AccountTransaction;
  loan: Loan | undefined; // set when a loan overpayment saved it
  effDate: Date;
  amount: number;
}

export interface InterestEntry {
  kind: "interest";
  key: string;
  interest: AccountTransaction;
  accountName: string | undefined;
  effDate: Date;
  amount: number;
  tax: number;
}

export interface TransferEntry {
  kind: "transfer";
  key: string;
  transfer: AccountTransaction;
  fromName: string | undefined;
  toName: string | undefined;
  effDate: Date;
  amount: number;
  fee: number;
  earned: number; // income recorded with the transfer
  earnedCategory: string | null;
  earnedAccountName: string | null; // set only when the income went to an account other than To
}

// A transfer's rows (both sides, fee, income), grouped once per list so each row reads its own group instead of
// rescanning the whole ledger.
function groupByTransfer(transactions: AccountTransaction[]) {
  return groupBy(transactions.filter(({ transferId }) => transferId != null), "transferId");
}

function transferFee(rows: AccountTransaction[]) {
  return Math.abs(rows.find(({ kind }) => kind === "fee")?.amount ?? 0);
}

// Every paid entry across all time — recurring cycles (dated by pay-date) + paid
// one-offs. The single source both the Home "Recently Paid" and Expenses "Paid"
// lists derive from, so advance payments and the legacy NULL-`paid_at` fallback
// resolve identically on every screen. Callers apply their own filter (Home = a
// rolling last-N-day window; Expenses = the whole selected month) over `effDate`.
export function usePaidLedger(): PaidEntry[] {
  const { expenses, paidCycles, resolveAmount } = useExpenses();
  const { transactions, isCardCharge, isCardAccount } = useAccounts();

  return useMemo(() => {
    const byId = keyBy(expenses, "id");
    const items: PaidEntry[] = [];

    // One-offs: paid, dated by paidDate (fallback createdAt for legacy rows).
    for (const e of expenses) {
      if (e.recurrence !== "one-off" || e.status !== "paid") {
        continue;
      }
      const created = new Date(e.createdAt);
      items.push({
        kind: "expense",
        key: e.id,
        expense: e,
        refDate: created,
        effDate: e.paidDate ? dayjs(e.paidDate).toDate() : created,
        amount: e.amount ?? 0,
        isCard: isCardCharge(e.id, null, null, e.accountId),
      });
    }

    // Recurring: one entry per payment, dated by when it was paid so an advance or part payment surfaces in the
    // month it was paid, not the due month. A paid cycle with no payment row (₱0, legacy) is one entry of its own.
    const cyclesWithPayments = new Set<string>();
    for (const t of transactions) {
      if (t.kind !== "payment" || t.expenseId == null || t.cycleYear == null || t.cycleMonth == null) {
        continue;
      }
      const e = byId[t.expenseId];
      if (!e || e.recurrence === "one-off") {
        continue;
      }
      cyclesWithPayments.add(monthKey(e.id, t.cycleYear, t.cycleMonth));
      items.push({
        kind: "expense",
        key: t.id,
        expense: e,
        refDate: new Date(t.cycleYear, t.cycleMonth, 1),
        effDate: new Date(t.createdAt),
        amount: Math.abs(t.amount),
        isCard: isCardAccount(t.accountId),
        paidTxn: t,
      });
    }

    for (const c of paidCycles) {
      const e = byId[c.expenseId];
      if (!e || e.recurrence === "one-off" || cyclesWithPayments.has(monthKey(e.id, c.year, c.month))) {
        continue;
      }
      items.push({
        kind: "expense",
        key: monthKey(e.id, c.year, c.month),
        expense: e,
        refDate: new Date(c.year, c.month, 1),
        effDate: effectivePaidDate(c.paidAt, e.dueDay, c.year, c.month),
        amount: resolveAmount(e, c.year, c.month),
        isCard: isCardCharge(e.id, c.year, c.month, e.accountId),
      });
    }

    return orderBy(items, "effDate", "desc");
  }, [expenses, paidCycles, resolveAmount, transactions, isCardCharge, isCardAccount]);
}

export function useBillPayments(): BillPaymentEntry[] {
  const { accounts, transactions, isCardAccount } = useAccounts();

  return useMemo(() => {
    const accountsById = keyBy(accounts, "id");
    const byTransfer = groupByTransfer(transactions);
    const items: BillPaymentEntry[] = [];

    for (const t of transactions) {
      if (t.kind !== "transfer" || t.amount >= 0 || !isCardAccount(t.accountId)) {
        continue;
      }
      const account = accountsById[t.accountId];
      if (!account) {
        continue;
      }
      const rows = t.transferId != null ? byTransfer[t.transferId] : [];
      const source = rows.find((o) => o.id !== t.id && o.kind === "transfer");
      items.push({
        kind: "billPayment",
        key: t.id,
        payment: t,
        account,
        sourceName: source ? accountsById[source.accountId]?.name : undefined,
        effDate: dayjs(t.createdAt).toDate(),
        amount: Math.abs(t.amount),
        fee: transferFee(rows),
      });
    }

    return orderBy(items, "effDate", "desc");
  }, [accounts, transactions, isCardAccount]);
}

// Transfers between own accounts, one entry per transfer (the From side, or the To
// side when the From account was deleted). Transfers into a credit card are bill
// payments and come from useBillPayments instead.
export function useTransfers(): TransferEntry[] {
  const { accounts, transactions, isCardAccount } = useAccounts();

  return useMemo(() => {
    const accountsById = keyBy(accounts, "id");
    const byTransfer = groupByTransfer(transactions);
    const items: TransferEntry[] = [];

    for (const t of transactions) {
      if (t.kind !== "transfer" || isCardAccount(t.accountId)) {
        continue;
      }
      const rows = t.transferId != null ? byTransfer[t.transferId] : [];
      const counterpart = rows.find((o) => o.id !== t.id && o.kind === "transfer");
      const isFromSide = t.amount < 0;
      if (isFromSide ? counterpart != null && isCardAccount(counterpart.accountId) : counterpart != null) {
        continue;
      }
      const ownName = accountsById[t.accountId]?.name;
      const otherName = counterpart ? accountsById[counterpart.accountId]?.name : undefined;
      const toAccountId = isFromSide ? counterpart?.accountId : t.accountId;
      const income = rows.find(({ kind }) => kind === "income");
      items.push({
        kind: "transfer",
        key: t.id,
        transfer: t,
        fromName: isFromSide ? ownName : undefined,
        toName: isFromSide ? otherName : ownName,
        effDate: dayjs(t.createdAt).toDate(),
        amount: Math.abs(t.amount),
        fee: transferFee(rows),
        earned: income?.amount ?? 0,
        earnedCategory: income?.category ?? null,
        earnedAccountName: income && income.accountId !== toAccountId ? accountsById[income.accountId]?.name ?? null : null,
      });
    }

    return orderBy(items, "effDate", "desc");
  }, [accounts, transactions, isCardAccount]);
}

// Every income entry, newest first, with the loan it came from. Activity, search and Stats read the loan here
// instead of each looking it up.
export function useIncomeEntries(): IncomeEntry[] {
  const { transactions } = useAccounts();
  const { loans } = useLoans();

  return useMemo(() => {
    const loansById = keyBy(loans, "id");
    const items = transactions
      .filter(({ kind }) => kind === "income")
      .map((t): IncomeEntry => ({
        kind: "income",
        key: t.id,
        income: t,
        loan: t.loanId != null ? loansById[t.loanId] : undefined,
        effDate: new Date(t.createdAt),
        amount: t.amount,
      }));
    return orderBy(items, "effDate", "desc");
  }, [transactions, loans]);
}

// One entry per interest credit, net of the tax withheld alongside it
// (creditInterest writes both rows with the same account + timestamp).
export function useInterestCredits(): InterestEntry[] {
  const { accounts, transactions } = useAccounts();

  return useMemo(() => {
    const accountsById = keyBy(accounts, "id");
    const taxByCredit = keyBy(
      transactions.filter((t) => t.kind === "tax"),
      (t) => `${t.accountId}|${t.createdAt}`
    );
    const items = transactions
      .filter((t) => t.kind === "interest")
      .map((t): InterestEntry => {
        const tax = Math.abs(taxByCredit[`${t.accountId}|${t.createdAt}`]?.amount ?? 0);
        return {
          kind: "interest",
          key: t.id,
          interest: t,
          accountName: accountsById[t.accountId]?.name,
          effDate: dayjs(t.createdAt).toDate(),
          amount: netInterest(t.amount, tax),
          tax,
        };
      });
    return orderBy(items, "effDate", "desc");
  }, [accounts, transactions]);
}
