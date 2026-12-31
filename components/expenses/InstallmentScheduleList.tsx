import React, { useMemo, useState } from "react";
import { View } from "react-native";
import dayjs from "dayjs";
import { useExpenses } from "@/context/ExpenseContext";
import { useAccounts } from "@/context/AccountContext";
import { usePayFlow } from "@/context/PayFlowContext";
import { BillMonthPanel } from "@/components/expenses/BillMonthPanel";
import { AppLabel } from "@/components/ui/AppLabel";
import { AppListRow, type RowTone } from "@/components/ui/AppListRow";
import { SwipeableRow } from "@/components/ui/SwipeableRow";
import type { Account, Expense } from "@/types";
import { billPaidOn } from "@/utils/accounts/billPaidOn";
import { maxBy, orderBy, partition, sumBy } from "@/utils/collections";
import { formatAmount } from "@/utils/formatAmount";
import { formatBillAmount } from "@/utils/expenses/formatBillAmount";
import { isFrozenMonth } from "@/utils/expenses/isFrozenMonth";
import {
  billedCycleState,
  statementOfCharge,
  type BilledCycleState,
} from "@/utils/expenses/installments/billedCycleState";
import { installmentChargeDate } from "@/utils/expenses/installments/installmentChargeDate";
import type { InstallmentCycle } from "@/utils/expenses/installments/installmentSchedule";
import { isPayoffCharge } from "@/utils/expenses/installments/isPayoffCharge";

export interface InstallmentScheduleListProps {
  expense: Expense;
  schedule: InstallmentCycle[];
  card: Account | undefined;
  today: Date;
}

interface BilledRow {
  cycle: InstallmentCycle;
  isPayoff: boolean;
  state: BilledCycleState;
}

const cycleKey = ({ year, month }: Pick<InstallmentCycle, "year" | "month">) => `${year}-${month}`;
const monthOf = ({ year, month }: Pick<InstallmentCycle, "year" | "month">) => dayjs(new Date(year, month, 1));
const billTitle = (cycle: InstallmentCycle) => `${monthOf(cycle).format("MMMM YYYY")} bill`;

// "Mar – Sep 2027 bills" within one year, "Nov 2027 – Feb 2028 bills" across years.
function farGroupTitle(first: InstallmentCycle, last: InstallmentCycle): string {
  const from = monthOf(first).format(first.year === last.year ? "MMM" : "MMM YYYY");
  return `${from} – ${monthOf(last).format("MMM YYYY")} bills`;
}

// A paid caption reads in the default caption colour (board frame 3); open and late captions keep the row's tone.
const captionToneOf = (tone: RowTone): RowTone => (tone === "positive" ? "neutral" : tone);

export function InstallmentScheduleList({ expense, schedule, card, today }: InstallmentScheduleListProps) {
  const { installmentLedger } = useExpenses();
  const { getPayments, getCardBills, transactions, billOverrides } = useAccounts();
  const payFlow = usePayFlow();
  const [isFarExpanded, setIsFarExpanded] = useState(false);
  const [pickedKey, setPickedKey] = useState<string | null>(null);

  const [billed, unbilled] = useMemo(
    () => partition(schedule, (cycle) => isFrozenMonth(expense.id, cycle.year, cycle.month, installmentLedger)),
    [schedule, expense.id, installmentLedger]
  );

  const billedRows = useMemo<BilledRow[]>(
    () =>
      orderBy(billed, "index", "desc").map((cycle) => {
        const payments = getPayments(expense.id, cycle.year, cycle.month);
        const chargeAt = maxBy(payments, "createdAt")?.createdAt ?? null;
        const isPayoff = payments.some((txn) => isPayoffCharge(txn, expense, installmentLedger.monthStatuses));
        const statement = statementOfCharge(card, chargeAt, getCardBills)?.statement;
        const paidOn =
          card != null && statement?.isPaid
            ? billPaidOn({ account: card, transactions, billOverrides, bill: statement })
            : null;
        const state = billedCycleState({ cycle, card, chargeAt, getCardBills, paidOn, isPayoff, today });
        return { cycle, isPayoff, state };
      }),
    [billed, expense, card, today, getPayments, getCardBills, transactions, billOverrides, installmentLedger.monthStatuses]
  );

  if (schedule.length === 0) {
    return null;
  }

  const [next, ...far] = unbilled;

  function togglePanel(cycle: InstallmentCycle) {
    const key = cycleKey(cycle);
    setPickedKey((current) => (current === key ? null : key));
  }

  function renderPanel(cycle: InstallmentCycle) {
    return pickedKey === cycleKey(cycle) ? (
      <BillMonthPanel expense={expense} year={cycle.year} month={cycle.month} />
    ) : null;
  }

  function renderUnbilledRow(cycle: InstallmentCycle) {
    const chargeDate = installmentChargeDate(card, cycle.year, cycle.month);
    const title = billTitle(cycle);
    const meta = `${cycle.number} of ${cycle.totalMonths}${chargeDate ? ` · charges ${dayjs(chargeDate).format("MMM D")}` : ""}`;
    const amountText = formatBillAmount(cycle.amount);
    return (
      <View key={cycleKey(cycle)}>
        <View testID={`installment-schedule-row-${cycleKey(cycle)}`}>
          <AppListRow
            icon="circle"
            isMuted
            title={title}
            meta={meta}
            amount={amountText}
            onPress={() => togglePanel(cycle)}
            accessibilityLabel={`${title}, ${amountText}, ${meta}`}
          />
        </View>
        {renderPanel(cycle)}
      </View>
    );
  }

  function renderFarGroup(cycles: InstallmentCycle[]) {
    const first = cycles[0];
    const last = cycles[cycles.length - 1];
    const title = farGroupTitle(first, last);
    const meta = `${first.number} to ${last.number} of ${first.totalMonths}`;
    const amountText = formatAmount(sumBy(cycles, (cycle) => cycle.amount ?? 0));
    const caption = `${cycles.length} bills`;
    return (
      <>
        <View testID="installment-schedule-far-group">
          {/* The group carries its first month's row id while collapsed; expanded, that month's own row takes it. */}
          <View testID={isFarExpanded ? undefined : `installment-schedule-row-${cycleKey(first)}`}>
            <AppListRow
              icon="layers"
              isMuted
              title={title}
              meta={meta}
              amount={amountText}
              caption={caption}
              onPress={() => setIsFarExpanded((expanded) => !expanded)}
              accessibilityLabel={`${title}, ${amountText}, ${meta}, ${caption}`}
            />
          </View>
        </View>
        {isFarExpanded && cycles.map(renderUnbilledRow)}
      </>
    );
  }

  function renderBilledRow({ cycle, isPayoff, state }: BilledRow) {
    const title = billTitle(cycle);
    const amountText = formatBillAmount(cycle.amount);
    const caption = state.caption ?? undefined;
    const row = (
      <View testID={`installment-schedule-row-${cycleKey(cycle)}`}>
        <SwipeableRow
          rightAction={{
            label: "Revert",
            icon: "rotate-ccw",
            tone: "negative",
            onPress: () => payFlow.unpay(expense, cycle.year, cycle.month),
          }}
        >
          <AppListRow
            icon={state.icon}
            iconTone={state.tone}
            title={title}
            meta={state.meta}
            amount={amountText}
            caption={caption}
            captionTone={captionToneOf(state.tone)}
            onPress={() => togglePanel(cycle)}
            accessibilityLabel={[title, amountText, state.meta, caption].filter(Boolean).join(", ")}
          />
        </SwipeableRow>
      </View>
    );
    return (
      <View key={cycleKey(cycle)}>
        {isPayoff ? <View testID="installment-schedule-payoff-group">{row}</View> : row}
        {renderPanel(cycle)}
      </View>
    );
  }

  return (
    <>
      <AppLabel className="px-5 mt-4">Schedule</AppLabel>
      {next != null && renderUnbilledRow(next)}
      {far.length === 1 && renderUnbilledRow(far[0])}
      {far.length > 1 && renderFarGroup(far)}
      {billedRows.map(renderBilledRow)}
    </>
  );
}
