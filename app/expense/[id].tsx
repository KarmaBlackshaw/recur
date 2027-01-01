import React, { useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, TouchableOpacity, View, type ScrollViewInstance } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import Feather from "@expo/vector-icons/Feather";
import dayjs from "dayjs";
import { useExpenses, type UndoMonth } from "@/context/ExpenseContext";
import { useAccounts } from "@/context/AccountContext";
import { usePayFlow } from "@/context/PayFlowContext";
import { useSnackbar } from "@/context/SnackbarContext";
import { BillMonthPanel, startOfPlan } from "@/components/expenses/BillMonthPanel";
import { InstallmentHero } from "@/components/expenses/InstallmentHero";
import { InstallmentScheduleList } from "@/components/expenses/InstallmentScheduleList";
import { PayOffInstallmentSheet, type PayOffInstallmentSheetRef } from "@/components/expenses/PayOffInstallmentSheet";
import { AppButton } from "@/components/ui/AppButton";
import { AppDetailRow } from "@/components/ui/AppDetailRow";
import { AppFormHeader } from "@/components/ui/AppFormHeader";
import { AppLabel } from "@/components/ui/AppLabel";
import { AppListRow, type RowTone } from "@/components/ui/AppListRow";
import { AppText } from "@/components/ui/AppText";
import { LoadingState } from "@/components/ui/LoadingState";
import { colors } from "@/constants/theme";
import {
  cycleStateOn,
  formatDaysLate,
  formatMonth,
  formatOrdinal,
  getDueDateForMonth,
  hasCycleIn,
  isOverdueOn,
  nextCycleDueDate,
} from "@/utils/dateHelpers";
import { formatAmount } from "@/utils/formatAmount";
import { expenseTitle } from "@/utils/expenseHelpers";
import { useDeleteExpense } from "@/utils/useDeleteExpense";
import { useToday } from "@/utils/useToday";
import { formatBillAmount } from "@/utils/expenses/formatBillAmount";
import { installmentChargeDate } from "@/utils/expenses/installments/installmentChargeDate";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";
import { payoffTargetCycle } from "@/utils/expenses/installments/payoffTargetCycle";
import { reminderLabel } from "@/utils/reminders";
import type { Expense, FeatherIconName } from "@/types";

interface Cycle {
  year: number;
  month: number;
}

const HISTORY_LIMIT = 24;

function parseNumberParam(value?: string): number | null {
  if (value == null) {
    return null;
  }
  const parsed = parseInt(value, 10);
  return isNaN(parsed) ? null : parsed;
}

// This month when it has a bill, else the next month that does.
function defaultCycle(expense: Expense): Cycle {
  const today = dayjs();
  if (hasCycleIn(expense, today.year(), today.month())) {
    return { year: today.year(), month: today.month() };
  }
  const next = nextCycleDueDate(expense, today.year(), today.month());
  return next ? { year: next.getFullYear(), month: next.getMonth() } : { year: today.year(), month: today.month() };
}

// Months with a bill, newest first: from this month (or the end month, when earlier) back to the start month.
function historyOf(expense: Expense): Cycle[] {
  const start = startOfPlan(expense);
  const first = dayjs(new Date(start.year, start.month, 1));
  let cursor = dayjs().startOf("month");
  if (expense.endYear != null && expense.endMonth != null) {
    const end = dayjs(new Date(expense.endYear, expense.endMonth, 1));
    if (end.isBefore(cursor)) {
      cursor = end;
    }
  }
  const cycles: Cycle[] = [];
  while (!cursor.isBefore(first) && cycles.length < HISTORY_LIMIT) {
    if (hasCycleIn(expense, cursor.year(), cursor.month())) {
      cycles.push({ year: cursor.year(), month: cursor.month() });
    }
    cursor = cursor.subtract(1, "month");
  }
  return cycles;
}

export default function BillScreen() {
  const params = useLocalSearchParams<{ id: string; year?: string; month?: string; action?: string }>();
  const {
    expenses,
    loading,
    getMonthStatus,
    getMonthPaidAt,
    getDisplayAmount,
    getBillProgress,
    installmentLedger,
    getInstallmentProgress,
    getInstallmentSchedule,
    isPlanPaidOffEarly,
  } = useExpenses();
  const { accounts, isCardAccount } = useAccounts();
  const payFlow = usePayFlow();
  const snackbar = useSnackbar();
  const confirmDelete = useDeleteExpense();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const payOffRef = useRef<PayOffInstallmentSheetRef>(null);
  const hasHandledAction = useRef(false);
  const [pickedCycle, setPickedCycle] = useState<Cycle | null>(null);

  const expense = expenses.find((e) => e.id === params.id);
  const isOneOff = expense?.recurrence === "one-off";
  const yearParam = parseNumberParam(params.year);
  const monthParam = parseNumberParam(params.month);
  const cycle: Cycle | null = expense
    ? pickedCycle ??
      (yearParam != null && monthParam != null ? { year: yearParam, month: monthParam } : defaultCycle(expense))
    : null;
  const isInstallmentPlan = expense != null && isInstallment(expense);
  const history = useMemo(
    () => (expense && !isOneOff && !isInstallmentPlan ? historyOf(expense) : []),
    [expense, isOneOff, isInstallmentPlan]
  );
  const today = useToday();

  // One-offs have no months to show; their editor is their screen.
  useEffect(() => {
    if (expense && isOneOff) {
      router.replace({ pathname: "/expense/add", params: { id: expense.id } });
    }
  }, [expense?.id, isOneOff]);

  // Opened from a reminder's "Mark paid": ask for the payment once the bill has loaded.
  useEffect(() => {
    if (hasHandledAction.current || params.action !== "pay" || !expense || isOneOff || !cycle) {
      return;
    }
    hasHandledAction.current = true;
    const isDue = cycleStateOn(expense, cycle.year, cycle.month) === "active";
    if (isDue && getMonthStatus(expense.id, cycle.year, cycle.month) === "unpaid") {
      payFlow.openPaySheet(expense, cycle.year, cycle.month);
    }
  }, [params.action, expense, isOneOff, cycle?.year, cycle?.month]);

  if (loading || isOneOff) {
    return (
      <SafeAreaView className="flex-1 bg-background">
        <LoadingState />
      </SafeAreaView>
    );
  }

  if (!expense || !cycle) {
    return (
      <SafeAreaView className="flex-1 bg-background items-center justify-center px-8 gap-4">
        <Feather name="inbox" size={40} color={colors.textMuted} />
        <AppText variant="meta" className="text-center">This bill no longer exists.</AppText>
        <AppButton label="Back" variant="tonal" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }

  const { year, month } = cycle;
  const title = expenseTitle(expense);
  const card = accounts.find((a) => a.id === expense.accountId);
  const subtitle = [title === expense.category ? null : expense.category, card?.name].filter(Boolean).join(" · ");
  const isCardPaid = isCardAccount(expense.accountId);
  const start = startOfPlan(expense);
  const endsText = expense.endYear != null ? formatMonth(expense.endYear, expense.endMonth ?? 0) : "No end month";

  const header = (
    <AppFormHeader
      title={title}
      subtitle={subtitle || undefined}
      right={
        <TouchableOpacity
          onPress={() => router.push({ pathname: "/expense/add", params: { id: expense.id, year, month } })}
          className="w-11 h-11 items-center justify-center"
          accessibilityRole="button"
          accessibilityLabel="Edit bill"
        >
          <Feather name="edit-2" size={20} color={colors.secondary} />
        </TouchableOpacity>
      }
    />
  );

  if (isInstallment(expense)) {
    const progress = getInstallmentProgress(expense);
    const schedule = getInstallmentSchedule(expense);
    const isPaidOffEarly = isPlanPaidOffEarly(expense);
    const isActiveCard = card != null && card.type === "credit" && card.archivedAt == null;
    const next = progress.nextUnbilled;
    const nextCharge = next
      ? {
          amount: next.amount ?? 0,
          chargeDate: installmentChargeDate(card, next.year, next.month),
          billMonth: { year: next.year, month: next.month },
        }
      : null;
    const canPayOff =
      isActiveCard &&
      progress.remainingAmount > 0 &&
      payoffTargetCycle(schedule, installmentLedger, expense.id) != null;
    const firstAmount = schedule[0]?.amount;

    const handlePaidOff = (undo: UndoMonth, amount: number) => {
      snackbar.show({
        message: `Billed ${formatAmount(amount)} to ${card?.name ?? "the card"}`,
        actionLabel: "Undo",
        onAction: undo,
      });
    };

    return (
      <SafeAreaView className="flex-1 bg-background">
        {header}

        <ScrollView ref={scrollRef} contentContainerClassName="pb-12" showsVerticalScrollIndicator={false}>
          <InstallmentHero
            expense={expense}
            progress={progress}
            isPaidOffEarly={isPaidOffEarly}
            nextCharge={nextCharge}
            onPayOff={canPayOff ? () => payOffRef.current?.present() : undefined}
          />

          <View className="mt-3 px-5">
            <AppDetailRow label="Card" value={card?.name ?? "Deleted card"} />
            <AppDetailRow label="Total" value={formatAmount(expense.installmentTotal)} />
            <AppDetailRow label="Monthly" value={formatBillAmount(expense.amount)} />
            {firstAmount != null && firstAmount !== expense.amount && (
              <AppDetailRow label="First month" value={formatAmount(firstAmount)} />
            )}
            <AppDetailRow label="First bill" value={formatMonth(start.year, start.month)} />
            <AppDetailRow label="Last bill" value={endsText} />
          </View>

          <InstallmentScheduleList expense={expense} schedule={schedule} card={card} today={today} />

          <AppButton
            testID="installment-delete"
            label="Delete expense"
            variant="destructive"
            className="mx-5 mt-8"
            onPress={() => confirmDelete(expense, year, month, () => router.back())}
          />
        </ScrollView>

        <PayOffInstallmentSheet ref={payOffRef} expense={expense} onPaidOff={handlePaidOff} />
      </SafeAreaView>
    );
  }

  const yearlyDue = dayjs(getDueDateForMonth(expense.dueDay, start.year, start.month));
  const repeatsText =
    expense.recurrence === "yearly"
      ? isCardPaid ? `Every ${yearlyDue.format("MMMM")}, with the card bill` : `Every ${yearlyDue.format("MMMM D")}`
      : isCardPaid ? "With the card bill" : `Monthly on the ${formatOrdinal(expense.dueDay)}`;
  const planAmountText = expense.isVariable
    ? "Changes each month"
    : formatBillAmount(expense.amount);

  function selectCycle(next: Cycle) {
    setPickedCycle(next);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }

  const renderHistoryRow = ({ year: rowYear, month: rowMonth }: Cycle) => {
    const monthStart = dayjs(new Date(rowYear, rowMonth, 1));
    const rowDue = getDueDateForMonth(expense.dueDay, rowYear, rowMonth);
    const isRowPaid = getMonthStatus(expense.id, rowYear, rowMonth) === "paid";
    const isRowLate = !isRowPaid && isOverdueOn(expense.dueDay, rowYear, rowMonth);
    const rowProgress = getBillProgress(expense, rowYear, rowMonth);
    const isRowPartPaid = !isRowPaid && rowProgress.paid > 0;
    const rowAmountText = formatBillAmount(isRowPartPaid ? rowProgress.left : getDisplayAmount(expense, rowYear, rowMonth));
    const meta = isRowPaid
      ? `Paid ${dayjs(getMonthPaidAt(expense.id, rowYear, rowMonth) ?? rowDue).format("MMM D")}`
      : isRowPartPaid
        ? `${formatAmount(rowProgress.paid)} paid`
        : isRowLate
          ? formatDaysLate(rowDue)
          : `Due ${dayjs(rowDue).format("MMM D")}`;
    const tone: RowTone = isRowPaid ? "positive" : isRowLate ? "negative" : "neutral";
    const icon: FeatherIconName = isRowPaid ? "check-circle" : isRowLate ? "alert-triangle" : "circle";
    const payLabel = `Mark ${monthStart.format("MMMM")} paid`;
    const pay = () => payFlow.pay(expense, rowYear, rowMonth);
    return (
      <AppListRow
        key={`${rowYear}-${rowMonth}`}
        icon={icon}
        iconTone={tone}
        title={monthStart.format("MMMM YYYY")}
        meta={meta}
        amount={rowAmountText}
        onPress={() => selectCycle({ year: rowYear, month: rowMonth })}
        accessibilityLabel={`${monthStart.format("MMMM YYYY")}, ${rowAmountText}, ${meta}`}
        accessibilityHint="Shows this month's bill"
        accessibilityActions={isRowPaid ? undefined : [{ name: "pay", label: payLabel }]}
        onAccessibilityAction={({ nativeEvent }) => {
          if (nativeEvent.actionName === "pay") {
            pay();
          }
        }}
      />
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-background">
      {header}

      <ScrollView ref={scrollRef} contentContainerClassName="pb-12" showsVerticalScrollIndicator={false}>
        <BillMonthPanel expense={expense} year={year} month={month} />

        <View className="mt-3 px-5">
          <AppDetailRow label="Repeats" value={repeatsText} />
          <AppDetailRow label="Amount" value={planAmountText} />
          <AppDetailRow label="Starts" value={formatMonth(start.year, start.month)} />
          <AppDetailRow label="Ends" value={endsText} />
          <AppDetailRow label="Reminder" value={isCardPaid ? "With the card bill" : reminderLabel(expense.reminderDaysBefore)} />
        </View>

        {history.length > 0 && (
          <>
            <AppLabel className="px-5 mt-4" accessibilityRole="header">History</AppLabel>
            {history.map(renderHistoryRow)}
          </>
        )}

        <AppButton
          label="Delete expense"
          variant="destructive"
          className="mx-5 mt-8"
          onPress={() => confirmDelete(expense, year, month, () => router.back())}
        />
      </ScrollView>
    </SafeAreaView>
  );
}
