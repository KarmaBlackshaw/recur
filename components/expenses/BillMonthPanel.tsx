import React from "react";
import { View } from "react-native";
import dayjs from "dayjs";
import { useExpenses } from "@/context/ExpenseContext";
import { useAccounts } from "@/context/AccountContext";
import { usePayFlow } from "@/context/PayFlowContext";
import { AppButton } from "@/components/ui/AppButton";
import { AppHeroAmount } from "@/components/ui/AppHeroAmount";
import { AppLabel } from "@/components/ui/AppLabel";
import { AppListRow } from "@/components/ui/AppListRow";
import { AppText } from "@/components/ui/AppText";
import { SwipeableRow } from "@/components/ui/SwipeableRow";
import {
  cycleStateOn,
  formatDaysLate,
  formatDueDate,
  formatMonth,
  getDueDateForMonth,
  isOverdueOn,
  type CycleState,
} from "@/utils/dateHelpers";
import { formatAmount } from "@/utils/formatAmount";
import { formatBillAmount } from "@/utils/expenses/formatBillAmount";
import type { Expense } from "@/types";

export interface BillMonthPanelProps {
  expense: Expense;
  year: number;
  month: number;
  isLate?: boolean;
}

// Bills saved before start months existed begin in the month they were created.
export function startOfPlan(expense: Expense): { year: number; month: number } {
  if (expense.startYear != null && expense.startMonth != null) {
    return { year: expense.startYear, month: expense.startMonth };
  }
  const created = dayjs(expense.createdAt);
  return { year: created.year(), month: created.month() };
}

// "Due today", "Due in 4 days", "Due Nov 30".
function dueLabel(due: Date): string {
  const when = formatDueDate(due);
  return `Due ${when === "Today" || when === "Tomorrow" ? when.toLowerCase() : when}`;
}

export function BillMonthPanel({ expense, year, month, isLate: isLateOverride }: BillMonthPanelProps) {
  const { getMonthStatus, getMonthPaidAt, getDisplayAmount, getBillProgress, isPlanPaidOffEarly } = useExpenses();
  const { accounts, nameOf, getPayments } = useAccounts();
  const payFlow = usePayFlow();

  const start = startOfPlan(expense);
  const cycleState = cycleStateOn(expense, year, month);
  const isDue = cycleState === "active";
  const due = getDueDateForMonth(expense.dueDay, year, month);
  const isPaid = getMonthStatus(expense.id, year, month) === "paid";
  const isLate = isLateOverride ?? (isDue && !isPaid && isOverdueOn(expense.dueDay, year, month));
  const amount = getDisplayAmount(expense, year, month);
  const payments = getPayments(expense.id, year, month);
  const progress = getBillProgress(expense, year, month);
  const isPartPaid = isDue && !isPaid && progress.paid > 0;
  const hasSharedAccount = payments.every((p) => p.accountId === payments[0]?.accountId);
  const paidFrom =
    payments.length > 0 && hasSharedAccount ? accounts.find((a) => a.id === payments[0]?.accountId)?.name : undefined;
  const amountText = formatBillAmount(isPartPaid ? progress.left : amount);
  const isSplitPaid = isPaid && payments.length >= 2;
  const hasPaymentsList = isDue && (isPaid ? payments.length >= 2 : payments.length >= 1);
  const isPayoffMonth = isPlanPaidOffEarly(expense) && year === expense.endYear && month === expense.endMonth;
  const unpayLabel = isPayoffMonth ? "Revert payoff" : "Mark unpaid";
  const unpayTestId = isPayoffMonth ? "bill-month-revert-payoff" : "bill-month-mark-unpaid";
  const notDueText: Record<Exclude<CycleState, "active">, string> = {
    "off-cycle": "Not due this month",
    "not-started": `Starts ${formatMonth(start.year, start.month)}`,
    ended: expense.endYear != null ? `Ended ${formatMonth(expense.endYear, expense.endMonth ?? 0)}` : "Ended",
  };
  const statusText =
    cycleState !== "active"
      ? notDueText[cycleState]
      : isPaid
        ? `Paid ${dayjs(getMonthPaidAt(expense.id, year, month) ?? due).format("MMM D")}${paidFrom ? ` from ${paidFrom}` : ""}`
        : isPartPaid
          ? `${formatAmount(progress.paid)} paid · ${isLate ? formatDaysLate(due) : `due ${dayjs(due).format("MMM D")}`}`
          : isLate
            ? `${formatDaysLate(due)} · due ${dayjs(due).format("MMM D")}`
            : dueLabel(due);
  const overline = `${dayjs(new Date(year, month, 1)).format("MMMM YYYY")} bill`;

  return (
    <>
      <View
        testID="bill-month-panel"
        className={`mx-5 mt-3 rounded-2xl border p-5 ${isLate ? "bg-overdue/[0.06] border-overdue/30" : "bg-surface border-border"}`}
      >
        <View accessible accessibilityLabel={`${overline}, ${amountText}, ${statusText}`}>
          <AppText variant="overline">{overline}</AppText>
          <AppHeroAmount value={amountText} tone={isDue ? "neutral" : "muted"} className="mt-1" />
          <AppText variant="meta" className={`mt-1 ${isLate ? "text-overdue" : ""}`}>
            {statusText}
          </AppText>
        </View>
        {isDue &&
          (isSplitPaid ? (
            <AppButton
              testID={unpayTestId}
              label={unpayLabel}
              variant="ghost"
              className="mt-4"
              onPress={() => payFlow.unpay(expense, year, month)}
            />
          ) : isPaid ? (
            <View className="flex-row gap-3 mt-4">
              <AppButton
                label="Edit payment"
                variant="tonal"
                className="flex-1"
                onPress={() => payFlow.openPaySheet(expense, year, month)}
              />
              <AppButton
                testID={unpayTestId}
                label={unpayLabel}
                variant="ghost"
                className="flex-1"
                onPress={() => payFlow.unpay(expense, year, month)}
              />
            </View>
          ) : (
            <AppButton
              testID="bill-month-mark-paid"
              label="Mark paid"
              className="mt-4"
              onPress={() => payFlow.openPaySheet(expense, year, month)}
            />
          ))}
      </View>

      {hasPaymentsList && (
        <>
          <AppLabel className="px-5 mt-4">Payments</AppLabel>
          {payments.map((row) => {
            const rowDate = dayjs(row.createdAt).format("MMM D, YYYY");
            const rowAccount = nameOf(row.accountId);
            const rowAmountText = formatAmount(Math.abs(row.amount));
            return (
              <SwipeableRow
                key={row.id}
                rightAction={{ label: "Revert", icon: "rotate-ccw", tone: "negative", onPress: () => payFlow.revertPayment(expense, row) }}
              >
                <AppListRow
                  icon="check-circle"
                  title={rowDate}
                  meta={rowAccount}
                  amount={rowAmountText}
                  onPress={() => payFlow.openPaymentSheet(expense, row)}
                  accessibilityLabel={`${rowDate}, ${rowAccount}, ${rowAmountText}`}
                />
              </SwipeableRow>
            );
          })}
        </>
      )}
    </>
  );
}
