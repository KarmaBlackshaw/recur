import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Alert } from "react-native";
import dayjs from "dayjs";
import { useNavigationContainerRef } from "expo-router";
import { PayConfirmSheet, type PayConfirmSheetRef } from "@/components/PayConfirmSheet";
import { PaySheet, type PayConfirmation, type PayDraft, type PaySheetRef, type PayTarget } from "@/components/PaySheet";
import { CardBillSheet, type CardBillDraft, type CardBillSheetRef } from "@/components/accounts/CardBillSheet";
import { AppButton } from "@/components/ui/AppButton";
import type { SheetFooter } from "@/components/ui/AppBottomSheet";
import { useAccounts } from "@/context/AccountContext";
import { useExpenses, type UndoMonth } from "@/context/ExpenseContext";
import { useSnackbar } from "@/context/SnackbarContext";
import { useTransferIn } from "@/context/TransferInContext";
import { expenseTitle } from "@/utils/expenseHelpers";
import { openExpense } from "@/utils/expenses/openExpense";
import { successHaptic } from "@/utils/haptics";
import { alertFailure } from "@/utils/accounts/alertFailure";
import type { OverdraftError } from "@/utils/accounts/OverdraftError";
import { isPaymentRefusal } from "@/utils/accounts/isPaymentRefusal";
import { canRestorePayConfirm } from "@/utils/expenses/canRestorePayConfirm";
import {
  NO_SHEET_TRANSFER_IN,
  sheetTransferInAfter,
  type TSheetTransferIn,
  type TSheetTransferInEvent,
} from "@/utils/expenses/sheetTransferIn";
import { useMemoizedFn } from "@/utils/useMemoizedFn";
import { focusedRouteKeys } from "@/utils/navigation/focusedRouteKeys";
import { parkedDraftStep } from "@/utils/navigation/parkedDraftStep";
import { returnToOrigin } from "@/utils/navigation/returnToOrigin";
import { formatAmount } from "@/utils/formatAmount";
import { round } from "@/utils/round";
import type { AccountTransaction, CardBill, Expense } from "@/types";

interface PayFlowValue {
  // Asks to confirm in a sheet, then pays when the amount is known (with an Undo snackbar); otherwise opens the Pay sheet to ask.
  pay: (expense: Expense, year: number, month: number) => Promise<void>;
  // Asks first, then reverses every payment of the month (with an Undo snackbar).
  unpay: (expense: Expense, year: number, month: number) => Promise<void>;
  // Always asks: amount, paid-on date and account. Use when the user wants to record details.
  openPaySheet: (expense: Expense, year: number, month: number) => void;
  // The Pay sheet for a bill row, with Details to open the bill's page.
  openBillSheet: (expense: Expense, year: number, month: number) => void;
  // The Pay sheet editing that one payment.
  openPaymentSheet: (expense: Expense, payment: AccountTransaction) => void;
  // The card bill sheet (statement amount + payment). Drops any parked draft.
  openCardBillSheet: (bill: CardBill, footer?: SheetFooter) => void;
  // Asks first, then reverts that one payment (with an Undo snackbar).
  revertPayment: (expense: Expense, payment: AccountTransaction) => Promise<void>;
}

type TParkedDraft =
  | { sheet: "pay"; draft: PayDraft; origin: string[] }
  | { sheet: "confirm"; target: PayTarget; origin: string[] }
  | { sheet: "cardBill"; draft: CardBillDraft; origin: string[] };

const PayFlowContext = createContext<PayFlowValue | null>(null);

function cycleSuffix(year: number, month: number): string {
  const cycle = dayjs(new Date(year, month, 1));
  return cycle.isSame(dayjs(), "month") ? "" : ` for ${cycle.format("MMMM")}`;
}

export function PayFlowProvider({ children }: { children: React.ReactNode }) {
  const paySheetRef = useRef<PaySheetRef>(null);
  const payConfirmRef = useRef<PayConfirmSheetRef>(null);
  const cardBillSheetRef = useRef<CardBillSheetRef>(null);
  const [parked, setParked] = useState<TParkedDraft | null>(null);
  const navigation = useNavigationContainerRef();
  const {
    expenses,
    getBillProgress,
    getMonthStatus,
    getInstallmentSchedule,
    isPlanPaidOffEarly,
    payMonth,
    payPart,
    updatePayment,
    revertPayment: revertPaymentRow,
    unpayMonth,
  } = useExpenses();
  const { getPayments } = useAccounts();
  const snackbar = useSnackbar();
  const transferInCtx = useTransferIn();
  const [sheetIds, setSheetIds] = useState<TSheetTransferIn>(NO_SHEET_TRANSFER_IN);
  const sheetIdsRef = useRef<TSheetTransferIn>(NO_SHEET_TRANSFER_IN);

  // The only writer of the per-sheet request ids; the reducer decides which requests to forget.
  function applySheetEvent(event: TSheetTransferInEvent): void {
    const { next, forget } = sheetTransferInAfter(sheetIdsRef.current, event);
    sheetIdsRef.current = next;
    setSheetIds(next);
    forget.forEach((id) => transferInCtx.forget(id));
  }

  const restorePayConfirm = useMemoizedFn(async (target: PayTarget): Promise<void> => {
    const fresh = expenses.find(({ id }) => id === target.expense.id);
    if (!fresh) {
      applySheetEvent({ type: "drop" });
      return;
    }
    const { year, month } = target;
    if (
      !canRestorePayConfirm({
        isPaid: getMonthStatus(fresh.id, year, month) === "paid",
        bill: getBillProgress(fresh, year, month).bill,
      })
    ) {
      applySheetEvent({ type: "drop" });
      return;
    }
    await askToPay({ ...target, expense: fresh });
  });

  useEffect(() => {
    if (parked == null) {
      return;
    }
    let hasLeft = false;
    let isDone = false;
    const check = () => {
      if (isDone) {
        return;
      }
      const step = parkedDraftStep(returnToOrigin(navigation.getRootState(), parked.origin), hasLeft);
      hasLeft = step.hasLeft;
      if (step.action === "restore") {
        isDone = true;
        setParked(null);
        switch (parked.sheet) {
          case "pay":
            paySheetRef.current?.restore(parked.draft);
            break;
          case "confirm":
            restorePayConfirm(parked.target);
            break;
          case "cardBill":
            cardBillSheetRef.current?.restore(parked.draft);
            break;
        }
        return;
      }
      if (step.action === "drop") {
        isDone = true;
        setParked(null);
        applySheetEvent({ type: "drop" });
      }
    };
    check();
    return navigation.addListener("state", check);
  }, [parked]);

  async function run(action: string, message: string, write: () => Promise<UndoMonth>) {
    try {
      const undo = await write();
      successHaptic();
      snackbar.show({ message, actionLabel: "Undo", onAction: undo });
    } catch (e) {
      const isRefused = isPaymentRefusal(e);
      if (!isRefused) {
        console.error(`Couldn't ${action}`, e);
      }
      alertFailure(`${isRefused ? "Can't" : "Couldn't"} ${action}`, e);
    }
  }

  function mark(expense: Expense, year: number, month: number, verb: "paid" | "unpaid", write: () => Promise<UndoMonth>) {
    const title = expenseTitle(expense);
    return run(`mark ${title} ${verb}`, `${title}${cycleSuffix(year, month)} marked ${verb}`, write);
  }

  // The Alert copy for reverting an early payoff: the plan's end month is the payoff month, and the revert reopens the
  // plan. Null for every other month, so those Alerts stay as they are.
  function payoffRevertAlert(
    expense: Expense,
    year: number,
    month: number,
    charged: number
  ): { title: string; message: string } | null {
    if (!isPlanPaidOffEarly(expense) || expense.endYear !== year || expense.endMonth !== month) {
      return null;
    }
    // After the reopen the payoff month bills again, so what's left is every cycle after the last other frozen one.
    const schedule = getInstallmentSchedule(expense);
    const frozenIndexes = schedule
      .filter((cycle) => (cycle.year !== year || cycle.month !== month) && (cycle.status === "paid" || cycle.paid > 0))
      .map(({ index }) => index);
    const totalMonths = schedule[0]?.totalMonths ?? 0;
    const left = totalMonths - (frozenIndexes.length === 0 ? 0 : Math.max(...frozenIndexes) + 1);
    return {
      title: "Revert early payoff?",
      message: `The ${formatAmount(charged)} charge is reversed and ${expenseTitle(expense)} goes back to monthly bills: ${left} ${left === 1 ? "month" : "months"} left.`,
    };
  }

  function presentPaySheet(target: PayTarget, footer?: SheetFooter): void {
    setParked(null);
    applySheetEvent({ type: "present" });
    paySheetRef.current?.present(target, footer);
  }

  function transferInFromPaySheet(draft: PayDraft, overdraft: OverdraftError, sourceId: string): void {
    setParked({ sheet: "pay", draft, origin: focusedRouteKeys(navigation.getRootState()) });
    const id = transferInCtx.start(overdraft, sourceId);
    applySheetEvent({ type: "start", sheet: "pay", id });
  }

  function transferInFromPayConfirm(target: PayTarget, overdraft: OverdraftError, sourceId: string): void {
    setParked({ sheet: "confirm", target, origin: focusedRouteKeys(navigation.getRootState()) });
    // Forget the restored sheet's pending request first: `start` would reuse its id for the same ask, and the
    // askSettled that captured that id would then wipe it. The PaySheet needs no drop: the sheet's dismissed event runs first.
    applySheetEvent({ type: "drop" });
    const id = transferInCtx.start(overdraft, sourceId);
    applySheetEvent({ type: "start", sheet: "confirm", id });
  }

  function transferInFromCardBillSheet(draft: CardBillDraft, overdraft: OverdraftError, sourceId: string): void {
    setParked({ sheet: "cardBill", draft, origin: focusedRouteKeys(navigation.getRootState()) });
    const id = transferInCtx.start(overdraft, sourceId);
    applySheetEvent({ type: "start", sheet: "cardBill", id });
  }

  async function askToPay(target: PayTarget): Promise<void> {
    const { expense, year, month } = target;
    // Read before the await: ask() settles after a Transfer in pressed from the sheet has started a new request.
    const captured = sheetIdsRef.current.confirm;
    const isConfirmed = await payConfirmRef.current?.ask(target);
    applySheetEvent({ type: "askSettled", captured });
    if (isConfirmed) {
      await mark(expense, year, month, "paid", () => payMonth(expense.id, year, month));
    }
  }

  async function payOrAsk(target: PayTarget): Promise<void> {
    setParked(null);
    applySheetEvent({ type: "present" });
    const { expense, year, month } = target;
    if (getBillProgress(expense, year, month).bill == null) {
      presentPaySheet(target);
      return;
    }
    await askToPay(target);
  }

  function unpay(expense: Expense, year: number, month: number): Promise<void> {
    const title = expenseTitle(expense);
    const count = getPayments(expense.id, year, month).length;
    const { paid } = getBillProgress(expense, year, month);
    const paidText = count === 0 ? "" : `${formatAmount(paid)} paid. `;
    const kept =
      count === 0
        ? ""
        : count === 1
          ? " The payment stays in the account history, marked as reverted."
          : ` ${count === 2 ? "Both" : `All ${count}`} payments stay in the account history, marked as reverted.`;
    const message = `${paidText}${dayjs(new Date(year, month, 1)).format("MMMM")} goes back to unpaid.${kept}`;
    const payoff = payoffRevertAlert(expense, year, month, paid);
    return new Promise((resolve) => {
      Alert.alert(payoff?.title ?? `Mark "${title}" unpaid?`, payoff?.message ?? message, [
        { text: "Cancel", style: "cancel", onPress: () => resolve() },
        {
          text: payoff ? "Revert payoff" : "Mark unpaid",
          style: "destructive",
          onPress: async () => {
            await mark(expense, year, month, "unpaid", () => unpayMonth(expense.id, year, month));
            resolve();
          },
        },
      ]);
    });
  }

  function revertPayment(expense: Expense, payment: AccountTransaction): Promise<void> {
    const { cycleYear: year, cycleMonth: month } = payment;
    if (year == null || month == null) {
      return Promise.resolve();
    }
    const title = expenseTitle(expense);
    const reopens =
      getMonthStatus(expense.id, year, month) === "paid"
        ? ` ${dayjs(new Date(year, month, 1)).format("MMMM")} goes back to unpaid.`
        : "";
    const message = `${formatAmount(Math.abs(payment.amount))} paid ${dayjs(payment.createdAt).format("MMM D")}.${reopens} The payment stays in the account history, marked as reverted.`;
    const payoff = payoffRevertAlert(expense, year, month, Math.abs(payment.amount));
    return new Promise((resolve) => {
      Alert.alert(payoff?.title ?? "Revert payment?", payoff?.message ?? message, [
        { text: "Cancel", style: "cancel", onPress: () => resolve() },
        {
          text: "Revert",
          style: "destructive",
          onPress: async () => {
            await run(`revert ${title} payment`, `${title}${cycleSuffix(year, month)} payment reverted`, () =>
              revertPaymentRow(payment.id)
            );
            resolve();
          },
        },
      ]);
    });
  }

  function openBillSheet(target: PayTarget) {
    const { expense, year, month } = target;
    presentPaySheet(target, (dismiss) => (
      <AppButton
        label="Details"
        variant="tonal"
        onPress={() => {
          dismiss();
          openExpense(expense, year, month);
        }}
      />
    ));
  }

  const value = useMemo<PayFlowValue>(
    () => ({
      pay: (expense, year, month) => payOrAsk({ expense, year, month }),
      unpay,
      openPaySheet: (expense, year, month) => presentPaySheet({ expense, year, month }),
      openBillSheet: (expense, year, month) => openBillSheet({ expense, year, month }),
      openPaymentSheet: (expense, { id, cycleYear, cycleMonth }) => {
        if (cycleYear == null || cycleMonth == null) {
          return;
        }
        presentPaySheet({ expense, year: cycleYear, month: cycleMonth, paymentId: id });
      },
      openCardBillSheet: (bill, footer) => {
        setParked(null);
        applySheetEvent({ type: "present" });
        cardBillSheetRef.current?.present(bill, footer);
      },
      revertPayment,
    }),
    [getBillProgress, getMonthStatus, getInstallmentSchedule, isPlanPaidOffEarly, getPayments, payMonth, unpayMonth, revertPaymentRow, snackbar]
  );

  async function confirm({ expense, year, month, paymentId }: PayTarget, { mode, ...payment }: PayConfirmation) {
    const title = expenseTitle(expense);
    const suffix = cycleSuffix(year, month);
    if (mode === "edit") {
      if (paymentId != null) {
        await run(`save ${title} payment`, `${title}${suffix} payment saved`, () => updatePayment(paymentId, payment));
      }
      return;
    }
    if (mode === "part") {
      // This render can't see the write, so what's left is worked out from before it (a part never moves the bill).
      const { left } = getBillProgress(expense, year, month);
      const leftText = left == null ? "" : `, ${formatAmount(round(left - payment.amount, 2))} left`;
      await run(`pay ${title}`, `${title}${suffix}: ${formatAmount(payment.amount)} paid${leftText}`, () =>
        payPart(expense.id, year, month, payment)
      );
      return;
    }
    await mark(expense, year, month, "paid", () => payMonth(expense.id, year, month, payment));
  }

  return (
    <PayFlowContext.Provider value={value}>
      {children}
      <PaySheet
        ref={paySheetRef}
        onConfirm={confirm}
        onTransferIn={transferInFromPaySheet}
        onDismiss={() => applySheetEvent({ type: "dismissed", sheet: "pay" })}
        transferInId={sheetIds.pay}
      />
      <CardBillSheet
        ref={cardBillSheetRef}
        onTransferIn={transferInFromCardBillSheet}
        onDismiss={() => applySheetEvent({ type: "dismissed", sheet: "cardBill" })}
        transferInId={sheetIds.cardBill}
      />
      <PayConfirmSheet ref={payConfirmRef} onTransferIn={transferInFromPayConfirm} transferInId={sheetIds.confirm} />
    </PayFlowContext.Provider>
  );
}

export function usePayFlow() {
  const ctx = useContext(PayFlowContext);
  if (!ctx) {
    throw new Error("usePayFlow must be used within PayFlowProvider");
  }
  return ctx;
}
