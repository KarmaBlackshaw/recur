import { AppState } from "react-native";
import React, {
  createContext,
  useContext,
  useReducer,
  useEffect,
  useRef,
  useCallback,
  useMemo,
} from "react";
import { useAsyncEffect } from "@/utils/useAsyncEffect";
import { useMemoizedFn } from "@/utils/useMemoizedFn";
import { keyBy, sortBy, sumBy } from "@/utils/collections";
import { round } from "@/utils/round";
import { formatAmount } from "@/utils/formatAmount";
import dayjs from "dayjs";
import type { AccountTransaction, Account, Expense, Status, MonthStatus, HomeBandSlot } from "@/types";
import { getAll as getAllExpenses, newExpense, planFieldsForUpdate } from "@/db/expenses";
import { getPreference, setPreference } from "@/db/preferences";
import { getAll as getAllMonths } from "@/db/expenseMonths";
import { editExpense, insertExpense, removeExpense, setMonthState, setPlanState, type TMonthAmount } from "@/db/expenseWrites";
import { monthKey, parseMonthKey } from "@/utils/monthKey";
import { scheduleAllNotifications, cancelAllNotifications, getExpenseReminders, getUnpaidBillReminders } from '@/utils/notifications';
import { useAccounts, type PaymentInput, type TLedgerPlan } from "@/context/AccountContext";
import { billProgress, canPayPart, type BillProgress } from "@/utils/expenses/billProgress";
import { billProgressOf } from "@/utils/expenses/billProgressOf";
import { displayAmountOf } from "@/utils/expenses/displayAmountOf";
import { canEndInstallmentPlan } from "@/utils/expenses/installments/canEndInstallmentPlan";
import { endPlanColumns } from "@/utils/expenses/installments/endPlanColumns";
import { installmentChargeAt } from "@/utils/expenses/installments/installmentChargeAt";
import { installmentCard, installmentPayAccountId } from "@/utils/expenses/installments/installmentPayAccountId";
import { installmentRevision, type TPlanColumns } from "@/utils/expenses/installments/installmentRevision";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";
import { isPaidOffEarly } from "@/utils/expenses/installments/isPaidOffEarly";
import { payoffDateBounds } from "@/utils/expenses/installments/payoffDateBounds";
import { planPayoff, type TPlanWrite } from "@/utils/expenses/installments/planPayoff";
import { planReopen } from "@/utils/expenses/installments/planReopen";
import { unbilledInstallmentHolds } from "@/utils/expenses/installments/unbilledInstallmentHolds";
import { monthMaps } from "@/utils/expenses/monthMaps";
import { monthStatusOf } from "@/utils/expenses/monthStatusOf";
import { payMonthAmount } from "@/utils/expenses/payMonthAmount";
import { BillPaymentError } from "@/utils/expenses/BillPaymentError";
import { installmentProgress, type InstallmentProgress } from "@/utils/expenses/installments/installmentProgress";
import {
  installmentSchedule,
  type InstallmentCycle,
  type InstallmentLedger,
} from "@/utils/expenses/installments/installmentSchedule";

interface State {
  expenses: Expense[];
  loading: boolean;
  userName: string | null;
  collapsedHomeBands: HomeBandSlot[];
  monthStatuses: Record<string, Status>;
  monthAmounts: Record<string, number | null>;
  monthPaidAts: Record<string, string | null>;
}

interface MonthState {
  status: Status;
  amount: number | null;
  paidAt: string | null;
}

// What paying a month records. Anything left out falls back to the expense: its amount (what's left once part-paid,
// or the month's own amount for variable bills), now, and its Pay from account (Cash when it has none or that one is
// archived or deleted).
export interface PayDetails {
  amount?: number | null;
  paidAt?: string;
  accountId?: string;
}

// Puts a month back exactly as it was before a write, all its payment transactions included.
export type UndoMonth = () => Promise<void>;

const PLAN_CHANGED = "This plan changed. Check it and try again.";

// The five plan columns a plan-level write sets, in the canonical form `planFieldsForUpdate` gives them, so the DB row
// and the in-memory expense get the same values.
function canonicalPlanColumns(expense: Expense, columns: TPlanColumns): TPlanColumns {
  const { endYear, endMonth, installmentMonths, installmentTotal } = planFieldsForUpdate(null, { ...expense, ...columns });
  return { endYear, endMonth, installmentMonths, installmentTotal, amount: columns.amount };
}

function planColumnsOf(expense: Expense): TPlanColumns {
  return {
    endYear: expense.endYear ?? null,
    endMonth: expense.endMonth ?? null,
    installmentMonths: expense.installmentMonths ?? null,
    installmentTotal: expense.installmentTotal ?? null,
    amount: expense.amount,
  };
}

function isSamePlan(a: TPlanColumns, b: TPlanColumns): boolean {
  return (
    a.endYear === b.endYear &&
    a.endMonth === b.endMonth &&
    a.installmentMonths === b.installmentMonths &&
    a.installmentTotal === b.installmentTotal &&
    a.amount === b.amount
  );
}

type Action =
  | { type: "LOAD"; payload: Expense[] }
  | { type: "ADD"; payload: Expense }
  | { type: "UPDATE"; payload: Expense }
  | { type: "REMOVE"; payload: string }
  | { type: "SET_USER_NAME"; payload: string | null }
  | { type: "SET_COLLAPSED_BANDS"; payload: HomeBandSlot[] }
  | { type: "LOAD_MONTHS"; payload: MonthStatus[] }
  | { type: "SET_MONTH"; payload: { expenseId: string; year: number; month: number } & MonthState }
  | { type: "SET_MONTH_AMOUNT"; payload: { expenseId: string; year: number; month: number; amount: number | null } };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "LOAD":
      return { ...state, expenses: action.payload, loading: false };
    case "ADD":
      return {
        ...state,
        expenses: sortBy([...state.expenses, action.payload], "dueDay"),
      };
    case "UPDATE":
      return {
        ...state,
        expenses: sortBy(
          state.expenses.map((e) => (e.id === action.payload.id ? action.payload : e)),
          "dueDay"
        ),
      };
    case "REMOVE":
      return {
        ...state,
        expenses: state.expenses.filter((e) => e.id !== action.payload),
      };
    case "SET_USER_NAME":
      return { ...state, userName: action.payload };
    case "SET_COLLAPSED_BANDS":
      return { ...state, collapsedHomeBands: action.payload };
    case "LOAD_MONTHS": {
      return { ...state, ...monthMaps(action.payload) };
    }
    case "SET_MONTH_AMOUNT": {
      const { expenseId, year, month, amount } = action.payload;
      return {
        ...state,
        monthAmounts: {
          ...state.monthAmounts,
          [monthKey(expenseId, year, month)]: amount,
        },
      };
    }
    case "SET_MONTH": {
      const { expenseId, year, month, status, amount, paidAt } = action.payload;
      const k = monthKey(expenseId, year, month);
      return {
        ...state,
        monthStatuses: { ...state.monthStatuses, [k]: status },
        monthAmounts: { ...state.monthAmounts, [k]: amount },
        monthPaidAts: { ...state.monthPaidAts, [k]: paidAt },
      };
    }
    default:
      return state;
  }
}

export interface PaidCycle {
  expenseId: string;
  year: number;
  month: number;
  paidAt: string | null;
}

interface ExpenseContextValue {
  expenses: Expense[];
  loading: boolean;
  userName: string | null;
  collapsedHomeBands: HomeBandSlot[];
  paidCycles: PaidCycle[];
  addExpense: (e: Omit<Expense, "id" | "createdAt">, monthlyAmount?: { year: number; month: number; amount: number | null }) => Promise<void>;
  updateExpense: (
    id: string,
    fields: Omit<Expense, "id" | "createdAt">,
    monthlyAmount?: { year: number; month: number; amount: number | null }
  ) => Promise<void>;
  deleteExpense: (id: string) => Promise<void>;
  setUserName: (name: string | null) => void;
  toggleHomeBand: (slot: HomeBandSlot) => Promise<void>;
  getMonthStatus: (id: string, year: number, month: number) => Status;
  getMonthAmount: (id: string, year: number, month: number) => number | null;
  // What the cycle costs: the amount paid for paid months, the amount frozen at a fixed bill's first part payment,
  // the month's own amount for variable expenses, else the expense's amount. Null when unknown (shown as TBD).
  getDisplayAmount: (expense: Expense, year: number, month: number) => number | null;
  getBillProgress: (expense: Expense, year: number, month: number) => BillProgress;
  resolveAmount: (expense: Expense, year: number, month: number) => number;
  getMonthPaidAt: (id: string, year: number, month: number) => string | null;
  // What a card's installment plans still have to bill. Lowers the card's available credit, never its balance.
  getUnbilledHold: (accountId: string) => number;
  // Recurring months only. All throw when the write fails (the month is left as it was).
  payMonth: (id: string, year: number, month: number, details?: PayDetails) => Promise<UndoMonth>;
  payPart: (id: string, year: number, month: number, details: PayDetails & { amount: number }) => Promise<UndoMonth>;
  updatePayment: (paymentId: string, details: { amount: number; paidAt: string; accountId: string }) => Promise<UndoMonth>;
  revertPayment: (paymentId: string) => Promise<UndoMonth>;
  unpayMonth: (id: string, year: number, month: number) => Promise<UndoMonth>;
  // Installment plans: the ledger the planners read, a plan's progress and schedule, and the two plan-level writes.
  installmentLedger: InstallmentLedger;
  getInstallmentProgress: (expense: Expense) => InstallmentProgress;
  getInstallmentSchedule: (expense: Expense) => InstallmentCycle[];
  isPlanPaidOffEarly: (expense: Expense) => boolean;
  payOffInstallment: (id: string, details: { amount: number; paidAt: string }) => Promise<UndoMonth>;
  endInstallmentPlan: (id: string) => Promise<{ endYear: number; endMonth: number }>;
  reloadAll: () => Promise<void>;
  rescheduleNotifications: () => void;
}

const ExpenseContext = createContext<ExpenseContextValue | null>(null);

function paymentNote(expense: Pick<Expense, "name" | "category">): string {
  return expense.name || expense.category;
}

function paymentInputOf(txn: AccountTransaction, expense: Pick<Expense, "name" | "category">): PaymentInput {
  return {
    accountId: txn.accountId,
    amount: Math.abs(txn.amount),
    note: txn.note ?? paymentNote(expense),
    createdAt: txn.createdAt,
  };
}

function paidSum(txns: AccountTransaction[]): number {
  return round(sumBy(txns, (t) => Math.abs(t.amount)), 2);
}

function latestDate(dates: string[]): string {
  return dates.reduce((latest, date) => (dayjs(date).isAfter(latest) ? date : latest));
}

function parseCollapsedBands(raw: string | null): HomeBandSlot[] {
  if (raw == null) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is HomeBandSlot => v === "current" || v === "next") : [];
  } catch {
    return [];
  }
}

export function ExpenseProvider({ children }: { children: React.ReactNode }) {
  const accounts = useAccounts();
  const [state, dispatch] = useReducer(reducer, {
    expenses: [],
    loading: true,
    userName: null,
    collapsedHomeBands: [],
    monthStatuses: {},
    monthAmounts: {},
    monthPaidAts: {},
  });
  const expensesById = useMemo(() => keyBy(state.expenses, "id"), [state.expenses]);

  useAsyncEffect(async function* () {
    try {
      const [rows, name, months, collapsedBands] = await Promise.all([
        getAllExpenses(),
        getPreference("user_name"),
        getAllMonths(),
        getPreference("homeCollapsedBands"),
      ]);
      yield;
      dispatch({ type: "LOAD", payload: rows });
      dispatch({ type: "SET_USER_NAME", payload: name });
      dispatch({ type: "SET_COLLAPSED_BANDS", payload: parseCollapsedBands(collapsedBands) });
      dispatch({ type: "LOAD_MONTHS", payload: months });
    } catch {
      yield;
      dispatch({ type: "LOAD", payload: [] });
      dispatch({ type: "LOAD_MONTHS", payload: [] });
    }
  }, []);

  // Every paid recurring cycle, derived from the month maps. The ledger keys off
  // these (by pay-date) rather than an expense's current-month status, so an
  // advance payment surfaces in the month it was actually paid.
  const paidCycles = useMemo<PaidCycle[]>(() => {
    const out: PaidCycle[] = [];
    for (const [k, status] of Object.entries(state.monthStatuses)) {
      if (status !== "paid") {
        continue;
      }
      const { id, year, month } = parseMonthKey(k);
      out.push({ expenseId: id, year, month, paidAt: state.monthPaidAts[k] ?? null });
    }
    return out;
  }, [state.monthStatuses, state.monthPaidAts]);

  const setUserName = useMemoizedFn((name: string | null) => {
    dispatch({ type: "SET_USER_NAME", payload: name });
  });

  const toggleHomeBand = useMemoizedFn(async (slot: HomeBandSlot) => {
    const next = state.collapsedHomeBands.includes(slot)
      ? state.collapsedHomeBands.filter((s) => s !== slot)
      : [...state.collapsedHomeBands, slot];
    try {
      await setPreference("homeCollapsedBands", JSON.stringify(next));
      dispatch({ type: "SET_COLLAPSED_BANDS", payload: next });
    } catch (err) {
      console.error("Saving collapsed bands failed", err);
    }
  });

  // A one-off's single payment: its amount from its Pay from account, dated when it was paid.
  const oneOffPayment = (
    id: string,
    expense: Pick<Expense, "name" | "category" | "accountId" | "amount" | "paidDate">
  ): NonNullable<TLedgerPlan["payments"]> => ({
    expenseId: id,
    cycleYear: null,
    cycleMonth: null,
    inputs: [
      {
        accountId: expense.accountId,
        amount: expense.amount,
        note: paymentNote(expense),
        createdAt: expense.paidDate ?? accounts.getPayments(id, null, null)[0]?.createdAt ?? new Date().toISOString(),
      },
    ],
  });

  // A plan's five columns from its total and months: the end its last cycle falls in, and the monthly amount that
  // splits what the frozen months left.
  const revisedFields = (existing: Expense | null, fields: Omit<Expense, "id" | "createdAt">): Omit<Expense, "id" | "createdAt"> => {
    if (!isInstallment(fields)) {
      return fields;
    }
    const now = dayjs();
    return {
      ...fields,
      ...installmentRevision(existing, installmentLedger, {
        total: fields.installmentTotal,
        months: fields.installmentMonths,
        startYear: fields.startYear ?? existing?.startYear ?? now.year(),
        startMonth: fields.startMonth ?? existing?.startMonth ?? now.month(),
      }),
    };
  };

  const addExpense = useMemoizedFn(
    async (input: Omit<Expense, "id" | "createdAt">, monthlyAmount?: TMonthAmount) => {
      const e = revisedFields(null, input);
      const expense = newExpense(e);
      const monthAmount = e.isVariable ? monthlyAmount : undefined;
      const { change, removedIds } = await accounts.prepareLedger(
        expense.recurrence === "one-off" ? { payments: oneOffPayment(expense.id, expense) } : {}
      );
      const inserted = await insertExpense(expense, { monthAmount, ledger: change });
      dispatch({ type: "ADD", payload: expense });
      if (monthAmount) {
        dispatch({ type: "SET_MONTH_AMOUNT", payload: { expenseId: expense.id, ...monthAmount } });
      }
      accounts.applyLedger(removedIds, inserted);
    }
  );

  // A plan with nothing left to bill (paid off early, ended or finished) keeps its plan columns whatever the edit sends:
  // only Revert reopens a paid-off plan.
  const isPlanLocked = (expense: Expense): boolean =>
    isInstallment(expense) &&
    (isPaidOffEarly(expense, state.monthStatuses) || installmentProgress(expense, installmentLedger).unbilledCount === 0);

  const updateExpense = useMemoizedFn(
    async (id: string, input: Omit<Expense, "id" | "createdAt">, monthlyAmount?: TMonthAmount) => {
      const existing = state.expenses.find((e) => e.id === id);
      if (!existing) {
        return;
      }
      const fields = isPlanLocked(existing) ? { ...input, ...planColumnsOf(existing) } : revisedFields(existing, input);
      const monthAmount = fields.isVariable ? monthlyAmount : undefined;
      const plan: TLedgerPlan = {};
      if (monthAmount && fields.recurrence !== "one-off") {
        const inputs = variableMonthPayments(id, fields, monthAmount);
        if (inputs) {
          plan.payments = { expenseId: id, cycleYear: monthAmount.year, cycleMonth: monthAmount.month, inputs };
        }
      }
      if (fields.recurrence === "one-off" && fields.status === "paid") {
        plan.payments = oneOffPayment(id, fields);
      } else if (existing.recurrence === "one-off") {
        plan.reverseIds = accounts.getPayments(id, null, null).map((t) => t.id);
      }
      const { change, removedIds } = await accounts.prepareLedger(plan);
      const inserted = await editExpense(id, fields, { monthAmount, ledger: change });
      dispatch({ type: "UPDATE", payload: { ...existing, ...fields, ...planFieldsForUpdate(existing, fields) } });
      if (monthAmount) {
        dispatch({ type: "SET_MONTH_AMOUNT", payload: { expenseId: id, ...monthAmount } });
      }
      accounts.applyLedger(removedIds, inserted);
    }
  );

  const getMonthStatus = useCallback(
    (id: string, year: number, month: number): Status => {
      return monthStatusOf({ expense: expensesById[id], year, month, monthStatuses: state.monthStatuses });
    },
    [expensesById, state.monthStatuses]
  );

  const getMonthAmount = useCallback(
    (id: string, year: number, month: number): number | null => {
      return state.monthAmounts[monthKey(id, year, month)] ?? null;
    },
    [state.monthAmounts]
  );

  // The month maps and payment rows every split, hold and planner reads.
  const installmentLedger = useMemo<InstallmentLedger>(
    () => ({
      monthStatuses: state.monthStatuses,
      monthAmounts: state.monthAmounts,
      monthPaidAts: state.monthPaidAts,
      getPayments: accounts.getPayments,
    }),
    [state.monthStatuses, state.monthAmounts, state.monthPaidAts, accounts.getPayments]
  );

  const unbilledHolds = useMemo(
    () => unbilledInstallmentHolds({ expenses: state.expenses, ...installmentLedger }),
    [state.expenses, installmentLedger]
  );

  const getUnbilledHold = useCallback((accountId: string): number => unbilledHolds[accountId] ?? 0, [unbilledHolds]);

  const getDisplayAmount = useCallback(
    (expense: Expense, year: number, month: number): number | null => displayAmountOf(expense, year, month, installmentLedger),
    [installmentLedger]
  );

  const getBillProgress = useCallback(
    (expense: Expense, year: number, month: number): BillProgress => billProgressOf(expense, year, month, installmentLedger),
    [installmentLedger]
  );

  const getInstallmentProgress = useCallback(
    (expense: Expense): InstallmentProgress => installmentProgress(expense, installmentLedger),
    [installmentLedger]
  );

  const getInstallmentSchedule = useCallback(
    (expense: Expense): InstallmentCycle[] => installmentSchedule(expense, installmentLedger),
    [installmentLedger]
  );

  const isPlanPaidOffEarly = useCallback(
    (expense: Expense): boolean => isPaidOffEarly(expense, state.monthStatuses),
    [state.monthStatuses]
  );

  const resolveAmount = useCallback(
    (expense: Expense, year: number, month: number): number => getDisplayAmount(expense, year, month) ?? 0,
    [getDisplayAmount]
  );

  const getMonthPaidAt = useCallback(
    (id: string, year: number, month: number): string | null => {
      return state.monthPaidAts[monthKey(id, year, month)] ?? null;
    },
    [state.monthPaidAts]
  );

  const rescheduleGeneration = useRef(0);
  const rescheduleQueue = useRef<Promise<void>>(Promise.resolve());

  const rescheduleNotifications = useMemoizedFn(() => {
    if (state.loading || accounts.isLoading) {
      return;
    }
    rescheduleGeneration.current += 1;
    const generation = rescheduleGeneration.current;
    const previous = rescheduleQueue.current;
    const run = (async () => {
      await previous;
      try {
        const enabled = await getPreference('notificationsEnabled');
        if (generation !== rescheduleGeneration.current) {
          return;
        }
        if (enabled === 'false') {
          await cancelAllNotifications();
          return;
        }
        const time = (await getPreference('reminderTime')) ?? '09:00';
        if (generation !== rescheduleGeneration.current) {
          return;
        }
        const now = new Date();
        await scheduleAllNotifications(
          [
            ...getExpenseReminders(
              state.expenses,
              getMonthStatus,
              (e, y, m) => getBillProgress(e, y, m).left,
              (id) => (accounts.isCardAccount(id) ? accounts.accounts.find((a) => a.id === id) : undefined),
              now
            ),
            ...getUnpaidBillReminders(accounts.getCardBills, now),
          ],
          time
        );
      } catch (err) {
        console.error('[notifications] reschedule error:', err);
      }
    })();
    rescheduleQueue.current = run;
  });

  useEffect(() => {
    rescheduleNotifications();
  }, [state.expenses, state.monthStatuses, state.monthAmounts, state.loading, accounts.isLoading, accounts.transactions, accounts.billOverrides, accounts.accounts]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (status) => {
      if (status === "active") {
        rescheduleNotifications();
      }
    });
    return () => subscription.remove();
  }, []);

  const commitMonth = useMemoizedFn(
    async (expenseId: string, year: number, month: number, next: MonthState, plan: TLedgerPlan): Promise<AccountTransaction[]> => {
      const { change, removedIds } = await accounts.prepareLedger(plan);
      const inserted = await setMonthState({ expenseId, year, month, ...next }, change);
      dispatch({ type: "SET_MONTH", payload: { expenseId, year, month, ...next } });
      accounts.applyLedger(removedIds, inserted);
      return inserted;
    }
  );

  // One plan-level write: the plan columns, the month (if any) and its card rows in one transaction. The canonical
  // columns are computed once and go to both the DB row and state.
  const commitPlan = useMemoizedFn(
    async ({ expenseId, columns, month, ledger }: TPlanWrite): Promise<{ inserted: AccountTransaction[]; columns: TPlanColumns }> => {
      const expense = state.expenses.find((e) => e.id === expenseId);
      if (!expense) {
        throw new BillPaymentError(PLAN_CHANGED);
      }
      const canonical = canonicalPlanColumns(expense, columns);
      const { change, removedIds } = await accounts.prepareLedger(ledger);
      const inserted = await setPlanState({ expenseId, columns: canonical }, month, change);
      dispatch({ type: "UPDATE", payload: { ...expense, ...canonical } });
      if (month) {
        dispatch({
          type: "SET_MONTH",
          payload: {
            expenseId,
            year: month.year,
            month: month.month,
            status: month.status,
            amount: month.amount ?? null,
            paidAt: month.paidAt ?? null,
          },
        });
      }
      accounts.applyLedger(removedIds, inserted);
      return { inserted, columns: canonical };
    }
  );

  // Puts a plan back as it was before a payoff or a reopen, unless the plan or the month's live payments changed since.
  const undoPlanWrite = useMemoizedFn(
    async ({ expected, liveIds, restore }: { expected: TPlanColumns; liveIds: string[]; restore: TPlanWrite }): Promise<void> => {
      const expense = state.expenses.find((e) => e.id === restore.expenseId);
      const currentIds = new Set(
        restore.month ? accounts.getPayments(restore.expenseId, restore.month.year, restore.month.month).map((t) => t.id) : []
      );
      const isUnchanged =
        expense !== undefined &&
        isSamePlan(planColumnsOf(expense), expected) &&
        currentIds.size === liveIds.length &&
        liveIds.every((id) => currentIds.has(id));
      if (!isUnchanged) {
        throw new BillPaymentError("This month changed since. Undo isn't available.");
      }
      await commitPlan(restore);
    }
  );

  const monthStateOf = (id: string, year: number, month: number): MonthState => {
    const k = monthKey(id, year, month);
    return {
      status: state.monthStatuses[k] ?? "unpaid",
      amount: state.monthAmounts[k] ?? null,
      paidAt: state.monthPaidAts[k] ?? null,
    };
  };

  const planCard = (expense: Expense): Account | undefined => installmentCard(expense, accounts.activeAccounts);

  const recurringExpense = (id: string): Expense => {
    const expense = state.expenses.find((e) => e.id === id);
    if (!expense || expense.recurrence === "one-off") {
      throw new Error("Only recurring expenses have months to pay");
    }
    return expense;
  };

  const paymentMonth = (paymentId: string) => {
    const payment = accounts.transactions.find((t) => t.id === paymentId && t.kind === "payment");
    if (!payment || payment.expenseId == null || payment.cycleYear == null || payment.cycleMonth == null) {
      throw new Error("Payment not found");
    }
    return { expense: recurringExpense(payment.expenseId), year: payment.cycleYear, month: payment.cycleMonth };
  };

  const withNewPayment = (
    expense: Expense,
    year: number,
    month: number,
    amount: number | null,
    { paidAt, accountId }: { paidAt: string; accountId?: string }
  ): PaymentInput[] => [
    ...accounts.getPayments(expense.id, year, month).map((t) => paymentInputOf(t, expense)),
    {
      accountId: installmentPayAccountId(expense, accountId, accounts.activeAccounts),
      amount,
      note: paymentNote(expense),
      createdAt: paidAt,
    },
  ];

  // Throws before anything is written when the month's new amount is below what's already paid toward it.
  const variableMonthPayments = (
    id: string,
    fields: Pick<Expense, "name" | "category">,
    { year, month, amount }: { year: number; month: number; amount: number | null }
  ): PaymentInput[] | undefined => {
    const rows = accounts.getPayments(id, year, month);
    if (state.monthStatuses[monthKey(id, year, month)] !== "paid") {
      const paid = paidSum(rows);
      if (rows.length > 0 && amount != null && amount < paid) {
        throw new BillPaymentError(`Already paid ${formatAmount(paid)} this month.`);
      }
      return undefined;
    }
    const settling = rows[rows.length - 1];
    if (!settling) {
      return undefined;
    }
    const others = rows.slice(0, -1);
    let settlingAmount = amount;
    if (others.length > 0) {
      const othersPaid = paidSum(others);
      settlingAmount = round((amount ?? 0) - othersPaid, 2);
      if (settlingAmount <= 0) {
        throw new BillPaymentError(`Already paid ${formatAmount(othersPaid)} this month.`);
      }
    }
    return [
      ...others.map((t) => paymentInputOf(t, fields)),
      { accountId: settling.accountId, amount: settlingAmount, note: paymentNote(fields), createdAt: settling.createdAt },
    ];
  };

  // The undo throws (leaving the month as it was) when restoring a payment would overdraw its account.
  const writeMonthPayments = useMemoizedFn(
    async (expense: Expense, year: number, month: number, next: MonthState, payments: PaymentInput[]): Promise<UndoMonth> => {
      const previous = monthStateOf(expense.id, year, month);
      const previousRows = accounts.getPayments(expense.id, year, month);
      await commitMonth(expense.id, year, month, next, {
        payments: { expenseId: expense.id, cycleYear: year, cycleMonth: month, inputs: payments },
      });
      return async () => {
        await writeMonthPayments(expense, year, month, previous, previousRows.map((t) => paymentInputOf(t, expense)));
      };
    }
  );

  const undoMonthReversal = useMemoizedFn(
    async ({
      expenseId,
      year,
      month,
      previous,
      reversalIds,
      liveIds,
    }: {
      expenseId: string;
      year: number;
      month: number;
      previous: MonthState;
      reversalIds: string[];
      liveIds: string[];
    }): Promise<void> => {
      const currentIds = new Set(accounts.getPayments(expenseId, year, month).map((t) => t.id));
      const isUnchanged = currentIds.size === liveIds.length && liveIds.every((id) => currentIds.has(id));
      if (!isUnchanged) {
        throw new BillPaymentError("This month changed since. Undo isn't available.");
      }
      await commitMonth(expenseId, year, month, previous, { undoReversalIds: reversalIds });
    }
  );

  const reverseMonthPayments = useMemoizedFn(
    async ({
      expense,
      year,
      month,
      next,
      paymentIds,
    }: {
      expense: Expense;
      year: number;
      month: number;
      next: MonthState;
      paymentIds: string[];
    }): Promise<UndoMonth> => {
      const previous = monthStateOf(expense.id, year, month);
      const reversing = new Set(paymentIds);
      const liveIds = accounts
        .getPayments(expense.id, year, month)
        .map((t) => t.id)
        .filter((id) => !reversing.has(id));
      const reversals = await commitMonth(expense.id, year, month, next, { reverseIds: paymentIds });
      const reversalIds = reversals.map((t) => t.id);
      return () => undoMonthReversal({ expenseId: expense.id, year, month, previous, reversalIds, liveIds });
    }
  );

  const payMonth = useMemoizedFn(
    async (id: string, year: number, month: number, details: PayDetails = {}): Promise<UndoMonth> => {
      const expense = recurringExpense(id);
      const progress = getBillProgress(expense, year, month);
      const amount = payMonthAmount(progress, details.amount);
      const card = planCard(expense);
      const paidAt = details.paidAt ?? (card ? installmentChargeAt(card, year, month, new Date()) : new Date().toISOString());
      const cost = progress.paid === 0 && amount == null ? null : round(progress.paid + (amount ?? 0), 2);
      return writeMonthPayments(
        expense,
        year,
        month,
        { status: "paid", amount: cost, paidAt },
        withNewPayment(expense, year, month, amount, { paidAt, accountId: details.accountId })
      );
    }
  );

  const payPart = useMemoizedFn(
    async (id: string, year: number, month: number, details: PayDetails & { amount: number }): Promise<UndoMonth> => {
      const expense = recurringExpense(id);
      const progress = getBillProgress(expense, year, month);
      if (!canPayPart(progress, details.amount)) {
        throw new BillPaymentError("That covers the bill. Use Mark as paid.");
      }
      const paidAt = details.paidAt ?? new Date().toISOString();
      return writeMonthPayments(
        expense,
        year,
        month,
        { status: "unpaid", amount: progress.bill, paidAt: null },
        withNewPayment(expense, year, month, details.amount, { paidAt, accountId: details.accountId })
      );
    }
  );

  const updatePayment = useMemoizedFn(
    async (paymentId: string, details: { amount: number; paidAt: string; accountId: string }): Promise<UndoMonth> => {
      const { expense, year, month } = paymentMonth(paymentId);
      if (!(details.amount > 0)) {
        throw new Error("Payment must be at least 0.01");
      }
      const previous = monthStateOf(expense.id, year, month);
      const rows = accounts.getPayments(expense.id, year, month);
      const others = rows.filter((t) => t.id !== paymentId);
      const payments = rows.map((t) =>
        t.id === paymentId
          ? {
              accountId: installmentPayAccountId(expense, details.accountId, accounts.activeAccounts),
              amount: details.amount,
              note: t.note ?? paymentNote(expense),
              createdAt: details.paidAt,
            }
          : paymentInputOf(t, expense)
      );
      if (previous.status !== "paid") {
        const progress = billProgress({
          bill: getDisplayAmount(expense, year, month),
          payments: others.map((t) => Math.abs(t.amount)),
          isPaid: false,
        });
        if (!canPayPart(progress, details.amount)) {
          throw new BillPaymentError("That covers the bill. Use Mark as paid.");
        }
        return writeMonthPayments(expense, year, month, previous, payments);
      }
      const isSettlingRow = rows[rows.length - 1]?.id === paymentId;
      const paidAt = isSettlingRow
        ? latestDate([details.paidAt, ...others.map((t) => t.createdAt)])
        : latestDate(previous.paidAt != null ? [previous.paidAt, details.paidAt] : [details.paidAt]);
      return writeMonthPayments(
        expense,
        year,
        month,
        { status: "paid", amount: round(paidSum(others) + details.amount, 2), paidAt },
        payments
      );
    }
  );

  // The billed month of a plan paid off early: unpaying it reopens the plan instead of only unpaying the month.
  const isPayoffMonth = (expense: Expense, year: number, month: number): boolean =>
    isPaidOffEarly(expense, state.monthStatuses) && expense.endYear === year && expense.endMonth === month;

  // Reverses every live row of the payoff month, unpays it and restores the plan's scheduled end. Undo re-caps the plan
  // and removes the reversals.
  const reopenPlan = useMemoizedFn(async (expense: Expense): Promise<UndoMonth> => {
    const write = planReopen({ expense, ledger: installmentLedger });
    if (!write.month) {
      throw new BillPaymentError(PLAN_CHANGED);
    }
    const { year, month } = write.month;
    const previous = monthStateOf(expense.id, year, month);
    const capped = planColumnsOf(expense);
    const reversing = new Set(write.ledger.reverseIds ?? []);
    const liveIds = accounts
      .getPayments(expense.id, year, month)
      .map((t) => t.id)
      .filter((id) => !reversing.has(id));
    const { inserted, columns } = await commitPlan(write);
    const reversalIds = inserted.map((t) => t.id);
    return () =>
      undoPlanWrite({
        expected: columns,
        liveIds,
        restore: {
          expenseId: expense.id,
          columns: capped,
          month: { expenseId: expense.id, year, month, ...previous },
          ledger: { undoReversalIds: reversalIds },
        },
      });
  });

  const revertPayment = useMemoizedFn(async (paymentId: string): Promise<UndoMonth> => {
    const { expense, year, month } = paymentMonth(paymentId);
    if (isPayoffMonth(expense, year, month)) {
      return reopenPlan(expense);
    }
    const previous = monthStateOf(expense.id, year, month);
    const others = accounts.getPayments(expense.id, year, month).filter((t) => t.id !== paymentId);
    // The month keeps its amount, so what's left is what was deleted; with no payments left a fixed month follows
    // the expense again.
    return reverseMonthPayments({
      expense,
      year,
      month,
      next: { status: "unpaid", amount: others.length === 0 && !expense.isVariable ? null : previous.amount, paidAt: null },
      paymentIds: [paymentId],
    });
  });

  const unpayMonth = useMemoizedFn(async (id: string, year: number, month: number): Promise<UndoMonth> => {
    const expense = recurringExpense(id);
    if (isPayoffMonth(expense, year, month)) {
      return reopenPlan(expense);
    }
    const previous = monthStateOf(id, year, month);
    // A fixed expense's month follows the expense again once unpaid; variable months keep their own amount.
    return reverseMonthPayments({
      expense,
      year,
      month,
      next: { status: "unpaid", amount: expense.isVariable ? previous.amount : null, paidAt: null },
      paymentIds: accounts.getPayments(id, year, month).map((t) => t.id),
    });
  });

  // Bills everything left as one charge on the plan's card in its first open month and ends the plan there. The target
  // and the date bounds come from current state, so a stale sheet can't bill the wrong month.
  const payOffInstallment = useMemoizedFn(
    async (id: string, { amount, paidAt }: { amount: number; paidAt: string }): Promise<UndoMonth> => {
      const expense = state.expenses.find((e) => e.id === id);
      if (!expense) {
        throw new BillPaymentError(PLAN_CHANGED);
      }
      const card = planCard(expense);
      if (!card) {
        throw new BillPaymentError("This plan has no active card to charge.");
      }
      const bounds = payoffDateBounds({
        expense,
        ledger: installmentLedger,
        card,
        getCardBills: accounts.getCardBills,
        today: new Date(),
      });
      const write = planPayoff({ expense, ledger: installmentLedger, activeAccounts: accounts.activeAccounts, amount, paidAt, bounds });
      if (!write.month) {
        throw new BillPaymentError(PLAN_CHANGED);
      }
      const { year, month } = write.month;
      const previous = monthStateOf(id, year, month);
      const previousColumns = planColumnsOf(expense);
      const previousRows = accounts.getPayments(id, year, month);
      const { inserted, columns } = await commitPlan(write);
      return () =>
        undoPlanWrite({
          expected: columns,
          liveIds: inserted.map((t) => t.id),
          restore: {
            expenseId: id,
            columns: previousColumns,
            month: { expenseId: id, year, month, ...previous },
            ledger: {
              payments: {
                expenseId: id,
                cycleYear: year,
                cycleMonth: month,
                inputs: previousRows.map((t) => paymentInputOf(t, expense)),
              },
            },
          },
        });
    }
  );

  // Ends a running plan at its last paid month; returns that month for the snackbar.
  const endInstallmentPlan = useMemoizedFn(async (id: string): Promise<{ endYear: number; endMonth: number }> => {
    const expense = state.expenses.find((e) => e.id === id);
    if (!expense) {
      throw new BillPaymentError(PLAN_CHANGED);
    }
    if (!canEndInstallmentPlan({ expense, ledger: installmentLedger })) {
      throw new BillPaymentError("This plan can't be ended early.");
    }
    const columns = endPlanColumns({ expense, ledger: installmentLedger });
    const { endYear, endMonth } = columns;
    if (endYear == null || endMonth == null) {
      throw new BillPaymentError(PLAN_CHANGED);
    }
    await commitPlan({ expenseId: id, columns, month: null, ledger: {} });
    return { endYear, endMonth };
  });

  const deleteExpense = useMemoizedFn(async (id: string) => {
    const expense = state.expenses.find((e) => e.id === id);
    const { change, removedIds } = await accounts.prepareLedger(
      expense?.recurrence === "one-off" ? { deletePayments: { expenseId: id, cycleYear: null, cycleMonth: null } } : {}
    );
    const inserted = await removeExpense(id, change);
    dispatch({ type: "REMOVE", payload: id });
    accounts.applyLedger(removedIds, inserted);
  });

  const reloadAll = useMemoizedFn(async () => {
    const [rows, months, name, collapsedBands] = await Promise.all([
      getAllExpenses(),
      getAllMonths(),
      getPreference("user_name"),
      getPreference("homeCollapsedBands"),
    ]);
    dispatch({ type: "LOAD", payload: rows });
    dispatch({ type: "LOAD_MONTHS", payload: months });
    dispatch({ type: "SET_USER_NAME", payload: name });
    dispatch({ type: "SET_COLLAPSED_BANDS", payload: parseCollapsedBands(collapsedBands) });
  });

  const value = useMemo<ExpenseContextValue>(
    () => ({
      expenses: state.expenses,
      loading: state.loading,
      userName: state.userName,
      collapsedHomeBands: state.collapsedHomeBands,
      paidCycles,
      addExpense,
      updateExpense,
      deleteExpense,
      setUserName,
      toggleHomeBand,
      getMonthStatus,
      getMonthAmount,
      getDisplayAmount,
      getBillProgress,
      resolveAmount,
      getUnbilledHold,
      getMonthPaidAt,
      payMonth,
      payPart,
      updatePayment,
      revertPayment,
      unpayMonth,
      installmentLedger,
      getInstallmentProgress,
      getInstallmentSchedule,
      isPlanPaidOffEarly,
      payOffInstallment,
      endInstallmentPlan,
      reloadAll,
      rescheduleNotifications,
    }),
    [
      state.expenses,
      state.loading,
      state.userName,
      state.collapsedHomeBands,
      paidCycles,
      getMonthStatus,
      getMonthAmount,
      getDisplayAmount,
      getBillProgress,
      resolveAmount,
      getUnbilledHold,
      getMonthPaidAt,
      installmentLedger,
      getInstallmentProgress,
      getInstallmentSchedule,
      isPlanPaidOffEarly,
    ]
  );

  return <ExpenseContext.Provider value={value}>{children}</ExpenseContext.Provider>;
}

export function useExpenses() {
  const ctx = useContext(ExpenseContext);
  if (!ctx) {
    throw new Error("useExpenses must be used within ExpenseProvider");
  }
  return ctx;
}
