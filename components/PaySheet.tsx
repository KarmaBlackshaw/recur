import React, { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { View } from "react-native";
import { Controller } from "react-hook-form";
import { useAppForm } from "@/utils/useAppForm";
import dayjs from "dayjs";
import { AppBottomSheet, type AppBottomSheetRef, type SheetFooter } from "@/components/ui/AppBottomSheet";
import { AppButton } from "@/components/ui/AppButton";
import { AppDateField } from "@/components/ui/AppDateField";
import { AppDetailRow } from "@/components/ui/AppDetailRow";
import { AppSelectField } from "@/components/ui/AppSelectField";
import { AppText } from "@/components/ui/AppText";
import { AppTextInput } from "@/components/ui/AppTextInput";
import { AccountPickerSheet, type AccountPickerSheetRef } from "@/components/AccountPickerSheet";
import { ShortfallCallout } from "@/components/accounts/ShortfallCallout";
import { useAccounts } from "@/context/AccountContext";
import { useExpenses } from "@/context/ExpenseContext";
import { CASH_ACCOUNT_ID } from "@/constants/accounts";
import { formatDaysLate, getDueDateForMonth, isOverdueOn } from "@/utils/dateHelpers";
import { stampPickedDay } from "@/utils/dates/stampPickedDay";
import { expenseTitle } from "@/utils/expenseHelpers";
import { billProgress, canPayPart } from "@/utils/expenses/billProgress";
import { formatAmount } from "@/utils/formatAmount";
import { installmentChargeAt } from "@/utils/expenses/installments/installmentChargeAt";
import { installmentCard, installmentPayAccountId } from "@/utils/expenses/installments/installmentPayAccountId";
import { overdraftFieldError } from "@/utils/accounts/overdraftFieldError";
import { payFromAccountId } from "@/utils/accounts/payFromAccountId";
import { usePaymentOverdraft } from "@/utils/accounts/usePaymentOverdraft";
import { paySheetHint } from "@/utils/expenses/paySheetHint";
import { resolvePayPaymentId } from "@/utils/expenses/resolvePayPaymentId";
import type { OverdraftError } from "@/utils/accounts/OverdraftError";
import { useTransferInReceipt } from "@/utils/accounts/useTransferInFlow";
import type { Expense } from "@/types";

export interface PayTarget {
  expense: Expense;
  year: number;
  month: number;
  paymentId?: string;
}

export interface PayConfirmation {
  amount: number;
  paidAt: string;
  accountId: string;
  mode: "settle" | "part" | "edit";
}

export interface PayFormValues {
  amount: string;
  paidAt: string;
  accountId: string;
}

export interface PayDraft {
  target: PayTarget;
  footer?: SheetFooter;
  values: PayFormValues;
}

export interface PaySheetRef {
  present: (target: PayTarget, footer?: SheetFooter) => void;
  restore: (draft: PayDraft) => void;
}

interface Props {
  onConfirm: (target: PayTarget, payment: PayConfirmation) => Promise<void>;
  onTransferIn: (draft: PayDraft, overdraft: OverdraftError, sourceId: string) => void;
  onDismiss?: () => void;
  transferInId?: string | null;
}

// How far back to look for a variable bill's last amount to prefill.
const AMOUNT_LOOKBACK_MONTHS = 12;
// No fixed snap points: the sheet sizes to the form.
const CONTENT_HEIGHT_SNAP: string[] = [];

export const PaySheet = forwardRef<PaySheetRef, Props>(function PaySheet(
  { onConfirm, onTransferIn, onDismiss, transferInId },
  ref
) {
  const sheetRef = useRef<AppBottomSheetRef>(null);
  const accountSheetRef = useRef<AccountPickerSheetRef>(null);
  const [target, setTarget] = useState<PayTarget | null>(null);
  const [footer, setFooter] = useState<SheetFooter>();
  const [isOpen, setIsOpen] = useState(false);
  const { expenses, getBillProgress, getDisplayAmount, getMonthAmount, getMonthPaidAt, getMonthStatus } = useExpenses();
  const { nameOf, activeAccounts, getBalance, getPayments } = useAccounts();
  const {
    control,
    handleSubmit,
    reset,
    watch,
    setValue,
    getValues,
    trigger,
    formState: { isValid },
  } = useAppForm<PayFormValues>({ mode: "onChange", defaultValues: { amount: "", paidAt: "", accountId: CASH_ACCOUNT_ID } });

  function lastKnownAmount(expense: Expense, year: number, month: number): number | null {
    for (let back = 0; back <= AMOUNT_LOOKBACK_MONTHS; back++) {
      const at = dayjs(new Date(year, month, 1)).subtract(back, "month");
      const amount = back === 0 ? getDisplayAmount(expense, year, month) : getMonthAmount(expense.id, at.year(), at.month());
      if (amount != null) {
        return amount;
      }
    }
    return null;
  }

  function openSheet(next: PayTarget, nextFooter: SheetFooter | undefined, values: PayFormValues) {
    reset(values, { keepFieldsRef: true });
    setTarget(next);
    // A function given to a state setter runs as an updater, so wrap it.
    setFooter(() => nextFooter);
    sheetRef.current?.present();
  }

  useImperativeHandle(ref, () => ({
    present: (next, nextFooter) => {
      const { expense, year, month } = next;
      const isPaid = getMonthStatus(expense.id, year, month) === "paid";
      const payments = getPayments(expense.id, year, month);
      const paymentId = resolvePayPaymentId({
        requestedId: next.paymentId,
        paymentIds: payments.map((t) => t.id),
        isPaid,
      });
      const editing = payments.find((t) => t.id === paymentId);
      if (editing) {
        openSheet({ ...next, paymentId: editing.id }, nextFooter, {
          amount: Math.abs(editing.amount).toFixed(2),
          paidAt: editing.createdAt,
          accountId: installmentPayAccountId(expense, editing.accountId, activeAccounts),
        });
        return;
      }
      const progress = getBillProgress(expense, year, month);
      const amount = progress.paid > 0 ? progress.left : lastKnownAmount(expense, year, month);
      // Months paid before pay dates were recorded date by their due date.
      const paidAt = isPaid
        ? getMonthPaidAt(expense.id, year, month) ??
          dayjs(getDueDateForMonth(expense.dueDay, year, month)).endOf("day").toISOString()
        : installmentChargeAt(installmentCard(expense, activeAccounts), year, month, new Date());
      openSheet({ ...next, paymentId: undefined }, nextFooter, {
        amount: amount != null ? amount.toFixed(2) : "",
        paidAt,
        accountId: installmentPayAccountId(expense, undefined, activeAccounts),
      });
    },
    restore: (draft) => {
      const fresh = expenses.find((e) => e.id === draft.target.expense.id);
      if (!fresh) {
        return;
      }
      const { year, month } = draft.target;
      const isPaid = getMonthStatus(fresh.id, year, month) === "paid";
      const paymentIds = getPayments(fresh.id, year, month).map((t) => t.id);
      if (resolvePayPaymentId({ requestedId: draft.target.paymentId, paymentIds, isPaid }) !== draft.target.paymentId) {
        return;
      }
      const isAccountActive = activeAccounts.some((a) => a.id === draft.values.accountId);
      openSheet({ ...draft.target, expense: fresh }, draft.footer, {
        ...draft.values,
        accountId: installmentPayAccountId(
          fresh,
          isAccountActive ? draft.values.accountId : payFromAccountId(fresh, activeAccounts),
          activeAccounts
        ),
      });
    },
  }));

  const planCard = target ? installmentCard(target.expense, activeAccounts) ?? null : null;

  const submit = (mode: PayConfirmation["mode"]) =>
    handleSubmit((values) => {
      if (!target) {
        return;
      }
      const payment: PayConfirmation = {
        amount: parseFloat(values.amount),
        paidAt: values.paidAt,
        accountId: planCard?.id ?? values.accountId,
        mode,
      };
      sheetRef.current?.dismiss(() => onConfirm(target, payment));
    });

  const watchedAccountId = watch("accountId");
  const accountId = planCard?.id ?? watchedAccountId;

  const overdraftFor = usePaymentOverdraft({
    isOpen,
    resetKey: target,
    accountId,
    getAmount: () => getValues("amount"),
    revalidate: () => trigger("amount"),
  });

  const rawAmount = watch("amount");
  const parsedAmount = parseFloat(rawAmount);
  const dueDate = target ? dayjs(getDueDateForMonth(target.expense.dueDay, target.year, target.month)) : null;
  const isPaidAlready = target != null && getMonthStatus(target.expense.id, target.year, target.month) === "paid";
  const isEditingPayment = target?.paymentId != null;
  const progress =
    target && !isEditingPayment && !isPaidAlready ? getBillProgress(target.expense, target.year, target.month) : null;
  const editProgress =
    target && isEditingPayment && !isPaidAlready
      ? billProgress({
          bill: getDisplayAmount(target.expense, target.year, target.month),
          payments: getPayments(target.expense.id, target.year, target.month)
            .filter((t) => t.id !== target.paymentId)
            .map((t) => Math.abs(t.amount)),
          isPaid: false,
        })
      : null;
  const latestPaidAt =
    target && progress ? getPayments(target.expense.id, target.year, target.month).at(-1)?.createdAt : undefined;
  const currentOverdraft = overdraftFor({ accountId, amount: rawAmount, paymentId: target?.paymentId });
  const receipt = useTransferInReceipt(transferInId, [accountId], currentOverdraft?.account.id);
  const buttonHint = paySheetHint({
    amount: parsedAmount,
    progress,
    isEditingPayment,
    hasOverdraft: currentOverdraft != null,
    accountBalance: getBalance(accountId),
  });
  const accountName = nameOf(accountId);
  const cycleLabel = target ? dayjs(new Date(target.year, target.month, 1)).format("MMMM") : "";
  const lateText =
    target && dueDate && !isPaidAlready && isOverdueOn(target.expense.dueDay, target.year, target.month)
      ? ` · ${formatDaysLate(dueDate.toDate())}`
      : "";

  return (
    <>
      <AppBottomSheet
        ref={sheetRef}
        title={
          target
            ? progress == null
              ? `Edit ${expenseTitle(target.expense)} payment`
              : `Pay ${expenseTitle(target.expense)}`
            : "Pay"
        }
        snapPoints={CONTENT_HEIGHT_SNAP}
        scrollable
        keyboardBlurBehavior="restore"
        onChange={(index) => setIsOpen(index >= 0)}
        onDismiss={onDismiss}
      >
        {target ? (
          <View className="px-5 pb-4">
            <AppText variant="meta" className="-mt-2 mb-2">
              {dueDate ? `${cycleLabel} bill · due ${dueDate.format("MMM D")}${lateText}` : `${cycleLabel} bill`}
            </AppText>
            {progress && progress.paid > 0 ? (
              <View className="mb-2">
                <AppDetailRow label="Paid so far" value={formatAmount(progress.paid)} />
                {progress.left != null && <AppDetailRow label="Left" value={formatAmount(progress.left)} />}
              </View>
            ) : null}
            <Controller
              control={control}
              name="paidAt"
              render={({ field: { value, onChange } }) => (
                <AppDateField
                  label="Paid on"
                  value={value}
                  onChange={(iso) => onChange(stampPickedDay(iso))}
                  minimumDate={latestPaidAt ? dayjs(latestPaidAt).toDate() : undefined}
                  maximumDate={new Date()}
                />
              )}
            />
            {planCard ? (
              <View testID="pay-from-locked">
                <AppSelectField
                  label="Pay from"
                  value={accountName}
                  onPress={() => accountSheetRef.current?.present()}
                  isLocked
                  lockedCaption={`Installments charge ${planCard.name}`}
                />
              </View>
            ) : (
              <AppSelectField label="Pay from" value={accountName} onPress={() => accountSheetRef.current?.present()} />
            )}
            <Controller
              control={control}
              name="amount"
              rules={{
                validate: (v, values) => {
                  const n = parseFloat(v);
                  if (isNaN(n) || !(isEditingPayment ? n > 0 : n >= 0)) {
                    return "Enter what you paid";
                  }
                  if (editProgress != null && !canPayPart(editProgress, n)) {
                    return "That covers the bill. Revert this payment and use Mark as paid.";
                  }
                  const overdraft = overdraftFor({ accountId: planCard?.id ?? values.accountId, amount: v, paymentId: target?.paymentId });
                  return overdraft?.message ?? true;
                },
              }}
              render={({ field: { value, onChange, onBlur }, fieldState }) => (
                <>
                  <AppTextInput
                    label="Amount (₱)"
                    isAmount
                    value={value}
                    onChangeText={onChange}
                    onBlur={onBlur}
                    placeholder="0.00"
                    error={overdraftFieldError({
                      fieldError: fieldState.error?.message,
                      overdraftMessage: currentOverdraft?.message,
                      isShown: fieldState.isTouched || currentOverdraft != null,
                    })}
                    testID="pay-amount-input"
                  />
                  <ShortfallCallout
                    fieldError={fieldState.error?.message}
                    overdraft={currentOverdraft}
                    surface="spend"
                    receipt={receipt}
                    onPress={(pressedOverdraft, sourceId) => {
                      const draft: PayDraft = { target, footer, values: getValues() };
                      sheetRef.current?.dismiss(() => onTransferIn(draft, pressedOverdraft, sourceId));
                    }}
                  />
                </>
              )}
            />
            <View className="mt-4 gap-2">
              {progress ? (
                <>
                  <AppButton
                    label="Mark as paid"
                    onPress={submit("settle")}
                    disabled={!isValid}
                    testID="pay-mark-paid-button"
                  />
                  <AppButton
                    label="Pay part, rest later"
                    variant="tonal"
                    onPress={submit("part")}
                    disabled={!isValid || !canPayPart(progress, parsedAmount)}
                    testID="pay-part-button"
                  />
                </>
              ) : (
                <AppButton
                  label="Save payment"
                  onPress={submit(isEditingPayment ? "edit" : "settle")}
                  disabled={!isValid}
                  testID="pay-save-button"
                />
              )}
              {buttonHint ? (
                <AppText variant="meta" className="text-center" testID="pay-sheet-hint">
                  {buttonHint}
                </AppText>
              ) : null}
              {footer?.(() => sheetRef.current?.dismiss())}
            </View>
          </View>
        ) : null}
      </AppBottomSheet>
      <AccountPickerSheet
        ref={accountSheetRef}
        title="Pay from"
        options={activeAccounts}
        value={accountId}
        onChange={(id) => setValue("accountId", id, { shouldDirty: true })}
      />
    </>
  );
});
