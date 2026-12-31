import React, { createContext, useCallback, useContext, useMemo, useReducer } from "react";
import dayjs from "dayjs";
import { useAsyncEffect } from "@/utils/useAsyncEffect";
import { useMemoizedFn } from "@/utils/useMemoizedFn";
import { round } from "@/utils/round";
import { keyBy, uniq } from "@/utils/collections";
import {
  getAll as getAllLoans,
  insert as insertLoan,
  update as updateLoanRow,
  remove as removeLoan,
  insertPayments,
  revert,
  setPhotos,
} from "@/db/loans";
import { saveLoanPhoto } from "@/utils/loanPhotos/saveLoanPhoto";
import { deleteLoanPhotos } from "@/utils/loanPhotos/deleteLoanPhotos";
import { remove as removeTransactions, updateLoanPayment, type TLoanExcessWrite } from "@/db/accountTransactions";
import { useAccounts } from "@/context/AccountContext";
import { buildReversal } from "@/utils/reversals/buildReversal";
import type { TLoanSummary } from "@/utils/loans/summarizeLoan";
import { isLoanPaymentOf } from "@/utils/loans/isLoanPaymentOf";
import { loanSummaries } from "@/utils/loans/loanSummaries";
import { loanOutChanges } from "@/utils/loans/loanOutChanges";
import { isLoanOutOf } from "@/utils/loans/isLoanOutOf";
import { maxPaymentOn } from "@/utils/loans/maxPaymentOn";
import { canChangeLoan } from "@/utils/loans/canChangeLoan";
import { canEditPayment } from "@/utils/loans/canEditPayment";
import { useToday } from "@/utils/useToday";
import { groupRepayments } from "@/utils/loans/groupRepayments";
import { findRepayment } from "@/utils/loans/findRepayment";
import { planPaymentEdit, type TPaymentEditPlan } from "@/utils/loans/planPaymentEdit";
import { planPaymentRemoval, type TPaymentRemovalPlan } from "@/utils/loans/planPaymentRemoval";
import type { AccountTransaction, Loan, LoanExcessInput, LoanInput, LoanPaymentInput, TRepayment } from "@/types";

interface State {
  loans: Loan[];
  isLoading: boolean;
}

type Action =
  | { type: "LOAD"; payload: Loan[] }
  | { type: "ADD_LOAN"; payload: Loan }
  | { type: "UPDATE_LOAN"; payload: Loan }
  | { type: "REMOVE_LOAN"; payload: string };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "LOAD":
      return { loans: action.payload, isLoading: false };
    case "ADD_LOAN":
      return { ...state, loans: [action.payload, ...state.loans] };
    case "UPDATE_LOAN":
      return { ...state, loans: state.loans.map((l) => (l.id === action.payload.id ? action.payload : l)) };
    case "REMOVE_LOAN":
      return { ...state, loans: state.loans.filter((l) => l.id !== action.payload) };
    default:
      return state;
  }
}

interface LoanContextValue {
  loans: Loan[];
  // Every loan, reverted ones included.
  allLoans: Loan[];
  isLoading: boolean;
  // The YYYY-MM-DD `summaries` was computed with.
  today: string;
  summaries: Record<string, TLoanSummary<AccountTransaction>>;
  paymentsOf: (loanId: string) => AccountTransaction[];
  incomeOf: (loanId: string) => AccountTransaction[];
  borrowerOf: (loanId: string | null) => string | undefined;
  addLoan: (input: LoanInput) => Promise<void>;
  updateLoan: (id: string, input: LoanInput) => Promise<void>;
  deleteLoan: (id: string) => Promise<void>;
  addPhotos: (id: string, pickedUris: string[]) => Promise<void>;
  removePhoto: (id: string, name: string) => Promise<void>;
  recordPayments: (payments: LoanPaymentInput[], excess?: LoanExcessInput) => Promise<void>;
  updatePayment: (txnId: string, p: LoanPaymentInput) => Promise<void>;
  deletePayment: (txnId: string) => Promise<void>;
  // Preview of what editing a payment does to its Overpayment income; `p.paidAt` already stamped.
  paymentEditPlan: (txnId: string, p: LoanPaymentInput) => TPaymentEditPlan;
  // What deleting or reverting one payment takes with it.
  paymentRemovalPlan: (txnId: string) => TPaymentRemovalPlan;
  // The same for a whole repayment (Revert repayment), across every loan it paid.
  repaymentRemovalPlan: (repayment: TRepayment) => TPaymentRemovalPlan;
  revertPayment: (txnId: string) => Promise<void>;
  revertLoan: (id: string) => Promise<void>;
  repayments: TRepayment[];
  revertRepayment: (repaymentId: string) => Promise<void>;
  reload: () => Promise<void>;
}

// The Overpayment income writes of an edit: the edited payment's own repayment, then the other repayments it un-settles.
function excessWritesOf({ excess, alsoDeleted }: TPaymentEditPlan): TLoanExcessWrite[] {
  const deletes = alsoDeleted.map(({ id }): TLoanExcessWrite => ({ kind: "delete", id }));
  switch (excess.kind) {
    case "delete":
      return [{ kind: "delete", id: excess.excess.id }, ...deletes];
    case "update":
      return [{ kind: "update", id: excess.excess.id, accountId: excess.accountId, createdAt: excess.createdAt }, ...deletes];
    case "none":
    case "keep":
      return deletes;
  }
}

const LoanContext = createContext<LoanContextValue | null>(null);

export function LoanProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(reducer, { loans: [], isLoading: true });
  const accounts = useAccounts();

  const reload = useMemoizedFn(async () => {
    const loans = await getAllLoans();
    dispatch({ type: "LOAD", payload: loans });
  });

  useAsyncEffect(async function* () {
    try {
      const loans = await getAllLoans();
      yield;
      dispatch({ type: "LOAD", payload: loans });
    } catch (e) {
      console.error(e);
      yield;
      dispatch({ type: "LOAD", payload: [] });
    }
  }, []);

  const paymentsOf = useCallback(
    (loanId: string) => accounts.transactions.filter(isLoanPaymentOf(loanId)),
    [accounts.transactions]
  );

  const incomeOf = useCallback(
    (loanId: string) => accounts.transactions.filter((t) => t.loanId === loanId && t.kind === "income"),
    [accounts.transactions]
  );

  const activeLoans = useMemo(() => state.loans.filter((l) => l.revertedAt == null), [state.loans]);

  const loansById = useMemo(() => keyBy(state.loans, "id"), [state.loans]);
  const borrowerOf = useCallback(
    (loanId: string | null) => (loanId == null ? undefined : loansById[loanId]?.borrower),
    [loansById]
  );

  const today = dayjs(useToday()).format("YYYY-MM-DD");

  const summaries = useMemo(
    () => loanSummaries({ loans: activeLoans, transactions: accounts.transactions, today }),
    [activeLoans, accounts.transactions, today]
  );

  const repayments = useMemo(
    () => groupRepayments({ transactions: accounts.transactions, loans: activeLoans, summaries }),
    [accounts.transactions, activeLoans, summaries]
  );

  const paymentEditPlan = useCallback(
    (txnId: string, p: LoanPaymentInput) =>
      planPaymentEdit({
        repayment: findRepayment(repayments, txnId),
        repayments,
        paymentId: txnId,
        next: { accountId: p.accountId, amount: round(p.amount, 2), createdAt: p.paidAt },
        paymentsOf,
        today,
      }),
    [repayments, paymentsOf, today]
  );

  const paymentRemovalPlan = useCallback(
    (txnId: string) =>
      planPaymentRemoval({ repayment: findRepayment(repayments, txnId), paymentIds: [txnId], repayments, paymentsOf, today }),
    [repayments, paymentsOf, today]
  );

  const repaymentRemovalPlan = useCallback(
    (repayment: TRepayment) =>
      planPaymentRemoval({
        repayment,
        paymentIds: repayment.payments.map(({ txn }) => txn.id),
        repayments,
        paymentsOf,
        today,
      }),
    [repayments, paymentsOf, today]
  );

  const assertDepositAccount = (accountId: string) => {
    const account = accounts.accounts.find((a) => a.id === accountId);
    if (!account) {
      throw new Error("Account not found");
    }
    if (account.type === "credit") {
      throw new Error("Loans can't use a credit card");
    }
    if (account.archivedAt) {
      throw new Error("Loans can't use an archived account");
    }
  };

  const addLoan = useMemoizedFn(async (input: LoanInput) => {
    if (input.accountId != null) {
      assertDepositAccount(input.accountId);
    }
    const principal = round(input.principal, 2);
    const error = accounts.overdraftError(loanOutChanges({ accountId: input.accountId, principal }));
    if (error) {
      throw error;
    }
    const loan = await insertLoan({ ...input, principal });
    dispatch({ type: "ADD_LOAN", payload: loan });
    await accounts.reload();
  });

  const updateLoan = useMemoizedFn(async (id: string, input: LoanInput) => {
    const existing = activeLoans.find((l) => l.id === id);
    if (!existing) {
      throw new Error("Loan not found");
    }
    if (input.accountId != null && input.accountId !== existing.accountId) {
      assertDepositAccount(input.accountId);
    }
    const next = { ...input, principal: round(input.principal, 2) };
    const payments = paymentsOf(id);
    if (!canChangeLoan({ current: { loan: existing, payments }, next: { loan: next, payments }, today })) {
      throw new Error("Payments exceed this loan");
    }
    const error = accounts.overdraftError(loanOutChanges(next), isLoanOutOf(id));
    if (error) {
      throw error;
    }
    await updateLoanRow(id, next);
    dispatch({ type: "UPDATE_LOAN", payload: { ...existing, ...next } });
    await accounts.reload();
  });

  const deleteLoan = useMemoizedFn(async (id: string) => {
    const error = accounts.overdraftError([], (t) => t.loanId === id);
    if (error) {
      throw error;
    }
    const photos = state.loans.find((l) => l.id === id)?.photos ?? [];
    await removeLoan(id);
    await accounts.reload();
    dispatch({ type: "REMOVE_LOAN", payload: id });
    await deleteLoanPhotos(photos);
  });

  const addPhotos = useMemoizedFn(async (id: string, pickedUris: string[]) => {
    const loan = state.loans.find((l) => l.id === id);
    if (!loan) {
      throw new Error("Loan not found");
    }
    const saved: string[] = [];
    try {
      for (const uri of pickedUris) {
        saved.push(await saveLoanPhoto(uri));
      }
      const photos = [...loan.photos, ...saved];
      await setPhotos(id, photos);
      dispatch({ type: "UPDATE_LOAN", payload: { ...loan, photos } });
    } catch (error) {
      await deleteLoanPhotos(saved);
      throw error;
    }
  });

  const removePhoto = useMemoizedFn(async (id: string, name: string) => {
    const loan = state.loans.find((l) => l.id === id);
    if (!loan) {
      throw new Error("Loan not found");
    }
    const photos = loan.photos.filter((photo) => photo !== name);
    await setPhotos(id, photos);
    dispatch({ type: "UPDATE_LOAN", payload: { ...loan, photos } });
    await deleteLoanPhotos([name]);
  });

  const recordPayments = useMemoizedFn(async (payments: LoanPaymentInput[], excess?: LoanExcessInput) => {
    if (payments.length === 0) {
      throw new Error("Nothing to record");
    }
    const loanIds = uniq(payments.map(({ loanId }) => loanId));
    if (loanIds.length !== payments.length) {
      throw new Error("One payment per loan");
    }
    const rounded: LoanPaymentInput[] = [];
    for (const p of payments) {
      const loan = activeLoans.find((l) => l.id === p.loanId);
      if (!loan) {
        throw new Error("Loan not found");
      }
      assertDepositAccount(p.accountId);
      const amount = round(p.amount, 2);
      if (amount < 0.01) {
        throw new Error("Payment must be at least 0.01");
      }
      const cap = maxPaymentOn({ loan, payments: paymentsOf(p.loanId), paidAt: p.paidAt, today });
      if (amount > cap) {
        throw new Error("Payment exceeds what's owed");
      }
      rounded.push({ ...p, amount });
    }
    const roundedExcess = excess && { ...excess, amount: round(excess.amount, 2) };
    if (roundedExcess && roundedExcess.amount < 0.01) {
      throw new Error("Excess must be at least 0.01");
    }
    await insertPayments(rounded, roundedExcess);
    await accounts.reload();
  });

  const updatePayment = useMemoizedFn(async (txnId: string, p: LoanPaymentInput) => {
    const loan = activeLoans.find((l) => l.id === p.loanId);
    const existing = paymentsOf(p.loanId).find((t) => t.id === txnId);
    if (!loan || !existing) {
      throw new Error("Payment not found");
    }
    if (p.accountId !== existing.accountId) {
      assertDepositAccount(p.accountId);
    }
    const amount = round(p.amount, 2);
    if (!canEditPayment({ loan, payments: paymentsOf(p.loanId), id: txnId, next: { amount, createdAt: p.paidAt }, today })) {
      throw new Error("Payment exceeds what's owed");
    }
    // A smaller repayment, one moved to another account, or Overpayment income that goes or moves lowers an account.
    const plan = paymentEditPlan(txnId, { ...p, amount });
    const error = accounts.overdraftError(plan.changes, (t) => plan.replacedIds.includes(t.id));
    if (error) {
      throw error;
    }
    await updateLoanPayment(txnId, { accountId: p.accountId, amount, paidAt: p.paidAt }, excessWritesOf(plan));
    await accounts.reload();
  });

  // The plans below are recomputed at confirm time, so a ledger change between the Alert and the tap is honoured.
  const deletePayment = useMemoizedFn(async (txnId: string) => {
    const { ids } = paymentRemovalPlan(txnId);
    const error = accounts.overdraftError([], (t) => ids.includes(t.id));
    if (error) {
      throw error;
    }
    await removeTransactions(ids);
    await accounts.reload();
  });

  const revertPayment = useMemoizedFn(async (txnId: string) => {
    await accounts.reverseTransactions(paymentRemovalPlan(txnId).ids);
  });

  const revertRepayment = useMemoizedFn(async (id: string) => {
    const repayment = repayments.find((r) => r.id === id);
    if (!repayment) {
      throw new Error("Already reverted");
    }
    await accounts.reverseTransactions(repaymentRemovalPlan(repayment).ids);
  });

  const revertLoan = useMemoizedFn(async (id: string) => {
    const loan = activeLoans.find((l) => l.id === id);
    if (!loan) {
      throw new Error("Loan not found");
    }
    const now = new Date().toISOString();
    const reversals = accounts.transactions.filter((t) => t.loanId === id).map((t) => buildReversal(t, now));
    const error = accounts.overdraftError(reversals);
    if (error) {
      throw error;
    }
    await revert(id, reversals, now);
    dispatch({ type: "UPDATE_LOAN", payload: { ...loan, revertedAt: now } });
    await accounts.reload();
  });

  const value = useMemo(
    () => ({
      loans: activeLoans,
      allLoans: state.loans,
      isLoading: state.isLoading,
      today,
      summaries,
      paymentsOf,
      incomeOf,
      borrowerOf,
      addLoan,
      updateLoan,
      deleteLoan,
      addPhotos,
      removePhoto,
      recordPayments,
      updatePayment,
      deletePayment,
      paymentEditPlan,
      paymentRemovalPlan,
      repaymentRemovalPlan,
      revertPayment,
      revertLoan,
      repayments,
      revertRepayment,
      reload,
    }),
    [
      activeLoans,
      state.loans,
      state.isLoading,
      today,
      summaries,
      paymentsOf,
      incomeOf,
      borrowerOf,
      repayments,
      paymentEditPlan,
      paymentRemovalPlan,
      repaymentRemovalPlan,
    ]
  );

  return <LoanContext.Provider value={value}>{children}</LoanContext.Provider>;
}

export function useLoans() {
  const ctx = useContext(LoanContext);
  if (!ctx) {
    throw new Error("useLoans must be used within LoanProvider");
  }
  return ctx;
}
