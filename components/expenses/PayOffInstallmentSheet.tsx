import React, { forwardRef, useImperativeHandle, useMemo, useRef } from "react";
import { View } from "react-native";
import { Controller } from "react-hook-form";
import dayjs from "dayjs";
import { useAppForm } from "@/utils/useAppForm";
import { useAccounts } from "@/context/AccountContext";
import { useExpenses, type UndoMonth } from "@/context/ExpenseContext";
import { AppBottomSheet, CONTENT_HEIGHT_SNAP, type AppBottomSheetRef } from "@/components/ui/AppBottomSheet";
import { AppButton } from "@/components/ui/AppButton";
import { AppDateField } from "@/components/ui/AppDateField";
import { AppDetailRow } from "@/components/ui/AppDetailRow";
import { AppHeroCard } from "@/components/ui/AppHeroCard";
import { AppText } from "@/components/ui/AppText";
import { AppTextInput } from "@/components/ui/AppTextInput";
import { alertFailure } from "@/utils/accounts/alertFailure";
import { availableCreditFor } from "@/utils/accounts/availableCreditFor";
import { billForPurchase } from "@/utils/cardBills";
import { stampPickedDay } from "@/utils/dates/stampPickedDay";
import { expenseTitle } from "@/utils/expenseHelpers";
import { payoffCreditImpact } from "@/utils/expenses/installments/payoffCreditImpact";
import { payoffDateBounds } from "@/utils/expenses/installments/payoffDateBounds";
import { payoffTargetCycle } from "@/utils/expenses/installments/payoffTargetCycle";
import { formatAmount } from "@/utils/formatAmount";
import type { Expense } from "@/types";

export interface PayOffInstallmentSheetRef {
  present: () => void;
}

interface PayOffInstallmentSheetProps {
  expense: Expense;
  onPaidOff: (undo: UndoMonth, amount: number) => void;
}

interface PayOffFormValues {
  amount: string;
  paidAt: string;
}

export const PayOffInstallmentSheet = forwardRef<PayOffInstallmentSheetRef, PayOffInstallmentSheetProps>(
  function PayOffInstallmentSheet({ expense, onPaidOff }, ref) {
    const sheetRef = useRef<AppBottomSheetRef>(null);
    const { getInstallmentSchedule, installmentLedger, payOffInstallment, getUnbilledHold } = useExpenses();
    const { accounts, getBalance, getCardBills } = useAccounts();
    const {
      control,
      handleSubmit,
      reset,
      watch,
      formState: { isValid },
    } = useAppForm<PayOffFormValues>({ mode: "onChange", defaultValues: { amount: "", paidAt: "" } });

    const card = accounts.find((a) => a.id === expense.accountId);
    const schedule = useMemo(() => getInstallmentSchedule(expense), [getInstallmentSchedule, expense]);
    const target = useMemo(
      () => payoffTargetCycle(schedule, installmentLedger, expense.id),
      [schedule, installmentLedger, expense.id]
    );
    const bounds = useMemo(
      () =>
        card
          ? payoffDateBounds({ expense, ledger: installmentLedger, card, getCardBills, today: new Date() })
          : { min: null, max: dayjs().endOf("day").toDate() },
      [card, expense, installmentLedger, getCardBills]
    );

    useImperativeHandle(ref, () => ({
      present: () => {
        // Today, unless the bounds start later; then their first day.
        const paidAt =
          bounds.min && dayjs().isBefore(bounds.min, "day")
            ? stampPickedDay(dayjs(bounds.min).startOf("day").toISOString())
            : new Date().toISOString();
        reset({ amount: target?.kind === "ready" ? target.left.toFixed(2) : "", paidAt });
        sheetRef.current?.present();
      },
    }));

    const onSubmit = handleSubmit(({ amount, paidAt }) => {
      sheetRef.current?.dismiss(async () => {
        const billed = parseFloat(amount);
        try {
          const undo = await payOffInstallment(expense.id, { amount: billed, paidAt });
          onPaidOff(undo, billed);
        } catch (e) {
          alertFailure("Couldn't pay off early", e);
        }
      });
    });

    const parsedAmount = parseFloat(watch("amount"));
    const amount = parsedAmount > 0 ? parsedAmount : 0;
    const paidAt = watch("paidAt");
    const paidDay = dayjs(paidAt || undefined);
    const bill =
      card?.statementDay != null && card.dueDay != null
        ? billForPurchase(card.statementDay, card.dueDay, paidDay.toDate())
        : null;
    const available = card
      ? availableCreditFor(card.creditLimit, getBalance(card.id), getUnbilledHold(card.id))
      : null;
    const impact =
      target?.kind === "ready" && available != null && amount > 0
        ? payoffCreditImpact({ available, remaining: target.left, amount })
        : null;
    // `impact` is only computed with a known `available`, so the "same" case can read it directly.
    let creditValue: string | null = null;
    let availableAfter = 0;
    if (impact != null && available != null) {
      if (impact.kind === "same") {
        creditValue = `${formatAmount(available)}, no change`;
        availableAfter = available;
      } else {
        creditValue = `${impact.kind} by ${formatAmount(impact.by)}`;
        availableAfter = impact.kind === "drops" ? available - impact.by : available + impact.by;
      }
    }
    // Over the limit after the payoff: the value takes the over-limit tone CreditDetails uses.
    const isOverLimitAfter = availableAfter < 0;
    const monthsLeft = target?.kind === "ready" ? schedule.length - target.cycle.index : 0;
    const blockedMonth = target ? dayjs(new Date(target.cycle.year, target.cycle.month, 1)).format("MMMM YYYY") : "";
    const minLabel = bounds.min ? dayjs(bounds.min).format("MMM D, YYYY") : null;

    return (
      <AppBottomSheet
        ref={sheetRef}
        title={`Pay off ${expenseTitle(expense)} early?`}
        snapPoints={CONTENT_HEIGHT_SNAP}
        keyboardBehavior="interactive"
        keyboardBlurBehavior="restore"
      >
        <View className="px-4 pb-4">
          {target?.kind === "blocked" ? (
            <AppText variant="meta" testID="payoff-blocked">
              {target.reason === "skipped"
                ? `Mark ${blockedMonth} paid first: it was skipped`
                : `Finish ${blockedMonth}'s part payment first`}
            </AppText>
          ) : (
            <>
              <AppText variant="meta">
                {monthsLeft === 1
                  ? "Do this once your bank approves it. The 1 month left moves onto one statement."
                  : `Do this once your bank approves it. The ${monthsLeft} months left move onto one statement.`}
              </AppText>
              <AppHeroCard
                tone="neutral"
                className="mt-3"
                overline={bill ? `Moves to the ${dayjs(bill.dueDate).format("MMMM")} bill` : "Moves to the next bill"}
                value={formatAmount(amount)}
                testID="payoff-hero"
              >
                {bill && card ? (
                  <AppText variant="meta" className="mt-1">
                    Charged {paidDay.format("MMM D")} to {card.name}
                  </AppText>
                ) : null}
              </AppHeroCard>
              <View className="mt-3">
                <Controller
                  control={control}
                  name="amount"
                  rules={{ validate: (v) => parseFloat(v) > 0 || "Enter an amount" }}
                  render={({ field: { value, onChange, onBlur }, fieldState }) => (
                    <AppTextInput
                      label="Amount (₱)"
                      isAmount
                      value={value}
                      onChangeText={onChange}
                      onBlur={onBlur}
                      placeholder="0.00"
                      error={fieldState.isTouched ? fieldState.error?.message : undefined}
                      testID="payoff-amount-input"
                    />
                  )}
                />
              </View>
              <View testID="payoff-date-field">
                <Controller
                  control={control}
                  name="paidAt"
                  rules={{
                    validate: (v) => {
                      const day = dayjs(v);
                      const isTooEarly = bounds.min != null && day.isBefore(bounds.min, "day");
                      if (isTooEarly || day.isAfter(bounds.max, "day")) {
                        return minLabel ? `Pick a date from ${minLabel} to today` : "Pick a date up to today";
                      }
                      return true;
                    },
                  }}
                  render={({ field: { value, onChange }, fieldState }) => (
                    <AppDateField
                      label="Date"
                      value={value}
                      onChange={(iso) => onChange(stampPickedDay(iso))}
                      minimumDate={bounds.min ?? undefined}
                      maximumDate={bounds.max}
                      error={fieldState.isDirty ? fieldState.error?.message : undefined}
                    />
                  )}
                />
              </View>
              <View className="mt-2">
                {creditValue != null && (
                  <AppDetailRow
                    label="Available credit"
                    value={creditValue}
                    tone={isOverLimitAfter ? "negative" : "neutral"}
                  />
                )}
                {bill && (
                  <AppDetailRow
                    label={`${dayjs(bill.dueDate).format("MMMM")} bill`}
                    value={`Due ${dayjs(bill.dueDate).format("MMM D")}`}
                  />
                )}
              </View>
            </>
          )}
          <View className="mt-4 gap-2">
            {target?.kind === "ready" && (
              <AppButton
                label={`Bill ${formatAmount(amount)} on ${paidDay.format("MMM D")}`}
                onPress={onSubmit}
                disabled={!isValid}
                testID="payoff-confirm"
              />
            )}
            <AppButton
              label="Cancel"
              variant="ghost"
              onPress={() => sheetRef.current?.dismiss()}
              testID="payoff-cancel"
            />
          </View>
        </View>
      </AppBottomSheet>
    );
  }
);
