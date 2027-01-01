import React from "react";
import { View } from "react-native";
import dayjs from "dayjs";
import { AppButton } from "@/components/ui/AppButton";
import { AppHeroCard } from "@/components/ui/AppHeroCard";
import { AppText } from "@/components/ui/AppText";
import type { Expense } from "@/types";
import { formatAmount } from "@/utils/formatAmount";
import { lastBillLabel } from "@/utils/expenses/installments/lastBillLabel";
import type { InstallmentProgress } from "@/utils/expenses/installments/installmentProgress";

interface InstallmentHeroProps {
  expense: Expense;
  progress: InstallmentProgress;
  isPaidOffEarly: boolean;
  nextCharge: {
    amount: number;
    chargeDate: Date | null;
    billMonth: { year: number; month: number };
  } | null;
  onPayOff?: () => void;
}

function nextChargeLine(nextCharge: NonNullable<InstallmentHeroProps["nextCharge"]>): string {
  const { amount, chargeDate, billMonth } = nextCharge;
  const month = dayjs(new Date(billMonth.year, billMonth.month, 1)).format("MMMM");
  const base = `Next ${formatAmount(amount)} joins the ${month} bill`;
  if (chargeDate == null) {
    return base;
  }
  return `${base} on ${dayjs(chargeDate).format("MMM D")}`;
}

export function InstallmentHero({ expense, progress, isPaidOffEarly, nextCharge, onPayOff }: InstallmentHeroProps) {
  const { billedCount, totalMonths, billedAmount, remainingAmount } = progress;

  if (remainingAmount > 0) {
    const fill = totalMonths > 0 ? Math.min(100, (billedCount / totalMonths) * 100) : 0;

    return (
      <AppHeroCard
        testID="installment-hero"
        tone="secondary"
        overline="Left to bill"
        value={formatAmount(remainingAmount)}
        className="mx-5 mt-3"
      >
        <View className="mt-3 h-1.5 rounded-full bg-white/10 overflow-hidden border-0">
          <View className="h-full rounded-full bg-secondary" style={{ width: `${fill}%` }} />
        </View>
        <View className="flex-row justify-between mt-2">
          <AppText variant="meta">{`${billedCount} of ${totalMonths} billed`}</AppText>
          <AppText variant="meta">{`${formatAmount(billedAmount)} so far`}</AppText>
        </View>
        {nextCharge != null && (
          <AppText variant="meta" className="mt-3">
            {nextChargeLine(nextCharge)}
          </AppText>
        )}
        {onPayOff != null && (
          <AppButton
            testID="installment-pay-off-early"
            label="Pay off early"
            variant="tonal"
            className="mt-4"
            onPress={onPayOff}
          />
        )}
      </AppHeroCard>
    );
  }

  const meta = isPaidOffEarly
    ? `Paid off early · ${billedCount === 1 ? "1 bill" : `${billedCount} bills`}`
    : `${totalMonths} of ${totalMonths}${lastBillLabel(expense)}`;

  return (
    <AppHeroCard
      testID="installment-hero"
      tone="paid"
      overline={isPaidOffEarly ? "Paid off early" : "Billed in full"}
      value={formatAmount(billedAmount)}
      className="mx-5 mt-3"
    >
      <AppText variant="meta" className="mt-1">
        {meta}
      </AppText>
    </AppHeroCard>
  );
}
