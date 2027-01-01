import React, { useEffect, useMemo, useRef, useState } from "react";
import { Alert, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Controller } from "react-hook-form";
import { useAppForm } from "@/utils/useAppForm";
import dayjs from "dayjs";
import { orderBy } from "@/utils/collections";
import Feather from "@expo/vector-icons/Feather";
import { AccountPickerSheet, type AccountPickerSheetRef } from "@/components/AccountPickerSheet";
import { AppTextInput } from "@/components/ui/AppTextInput";
import { AppText } from "@/components/ui/AppText";
import { AppButton } from "@/components/ui/AppButton";
import { AppDateField } from "@/components/ui/AppDateField";
import { AppFormHeader } from "@/components/ui/AppFormHeader";
import { AppFormScrollView } from "@/components/ui/AppFormScrollView";
import { AppSelectField } from "@/components/ui/AppSelectField";
import { LoadingState } from "@/components/ui/LoadingState";
import { ShortfallCallout } from "@/components/accounts/ShortfallCallout";
import { LoanSplitPreview } from "@/components/loans/LoanSplitPreview";
import { PaymentCallout } from "@/components/loans/PaymentCallout";
import { alertFailure } from "@/utils/accounts/alertFailure";
import { logFailure } from "@/utils/accounts/logFailure";
import { overdraftFieldError } from "@/utils/accounts/overdraftFieldError";
import { useTransferInFlow } from "@/utils/accounts/useTransferInFlow";
import { stampPickedDay } from "@/utils/dates/stampPickedDay";
import { useLoans } from "@/context/LoanContext";
import { useAccounts } from "@/context/AccountContext";
import { maxPaymentOn } from "@/utils/loans/maxPaymentOn";
import { canEditPayment } from "@/utils/loans/canEditPayment";
import { deletePaymentMessage } from "@/utils/loans/deletePaymentMessage";
import { paymentEditNotices } from "@/utils/loans/paymentEditNotices";
import type { TPaymentEditPlan } from "@/utils/loans/planPaymentEdit";
import { splitLoanPayment, type TLoanPaymentSplit, type TLoanPaymentTarget } from "@/utils/loans/splitLoanPayment";
import { formatAmount } from "@/utils/formatAmount";
import { useDiscardGuard } from "@/utils/useDiscardGuard";
import { CASH_ACCOUNT_ID } from "@/constants/accounts";
import { OVERPAYMENT_CATEGORY } from "@/constants/categories";
import { colors } from "@/constants/theme";
import type { AccountTransaction, Loan } from "@/types";

interface FormValues {
  amount: string;
  accountId: string;
  paidAt: string;
}

interface FormProps {
  // The loans this payment is split across: one, or each active loan of a borrower (oldest first).
  choices: Loan[];
  // Set when editing an existing payment.
  payment?: AccountTransaction;
}

function PaymentForm({ choices, payment }: FormProps) {
  const accountSheetRef = useRef<AccountPickerSheetRef>(null);
  const loans = useLoans();
  const { accounts, activeAccounts, transactions, overdraftError, nameOf } = useAccounts();
  const depositAccounts = activeAccounts.filter((a) => a.type !== "credit");
  const isEditing = payment != null;
  const today = dayjs().format("YYYY-MM-DD");

  function suggestedAccountOf(loan: Loan) {
    return depositAccounts.find((a) => a.id === loan.accountId)?.id ?? CASH_ACCOUNT_ID;
  }

  function excessOf({ total, unplaced }: TLoanPaymentSplit) {
    return !isEditing && total >= 0.01 ? unplaced : 0;
  }

  const {
    control,
    handleSubmit,
    getValues,
    setValue,
    trigger,
    watch,
    formState: { isValid, isSubmitting, isDirty },
  } = useAppForm<FormValues>({
    mode: "onChange",
    defaultValues: payment
      ? {
          amount: Math.abs(payment.amount).toFixed(2),
          accountId: payment.accountId,
          paidAt: payment.createdAt,
        }
      : {
          amount: "",
          accountId: suggestedAccountOf(choices[0]),
          paidAt: dayjs().startOf("day").toISOString(),
        },
  });
  const { allowLeave } = useDiscardGuard(isDirty);

  // A loan's cap depends only on the date, so caps are worked out once per date, not on every keystroke.
  const targetsOn = useMemo(() => {
    const cache = new Map<string, TLoanPaymentTarget[]>();
    return (paidAt: string) => {
      const cached = cache.get(paidAt);
      if (cached) {
        return cached;
      }
      const targets = choices.map((loan) => {
        // The payment being edited is left out so it doesn't count against itself.
        const payments = loans.paymentsOf(loan.id).filter(({ id }) => id !== payment?.id);
        return { loan, payments, cap: maxPaymentOn({ loan, payments, paidAt, today }) };
      });
      cache.set(paidAt, targets);
      return targets;
    };
  }, [choices, loans.paymentsOf, payment?.id, today]);

  function splitFor(amount: string, paidAt: string) {
    return splitLoanPayment({ amount: parseFloat(amount), targets: targetsOn(paidAt), paidAt, today });
  }

  // The split being saved stays on screen while it animates away; the saved payment would otherwise re-split
  // against the new balances.
  const [savedSplit, setSavedSplit] = useState<TLoanPaymentSplit>();
  const split = savedSplit ?? splitFor(watch("amount"), watch("paidAt"));
  const excess = excessOf(split);

  // Re-check when balances change, so a transfer in clears the error.
  useEffect(() => {
    if (getValues("amount") && !savedSplit) {
      trigger("amount");
    }
  }, [transactions]);

  // What saving the edit does to the repayment's Overpayment income. Nothing to plan for a new payment or an
  // unusable amount (a NaN amount would read as unsettled and plan a delete).
  function planFor({ amount, accountId, paidAt }: FormValues) {
    const parsed = parseFloat(amount);
    if (!payment || isNaN(parsed) || parsed < 0.01) {
      return undefined;
    }
    return loans.paymentEditPlan(payment.id, {
      loanId: choices[0].id,
      accountId,
      amount: parsed,
      paidAt: stampPickedDay(paidAt, payment.createdAt),
    });
  }

  // Only an edit can lower a balance: a smaller repayment, or one moved to another account. The plan's removed or
  // moved Overpayment income counts too.
  function overdraftOf(plan: TPaymentEditPlan | undefined) {
    if (!plan) {
      return undefined;
    }
    return overdraftError(plan.changes, (t) => plan.replacedIds.includes(t.id));
  }

  // watch, not getValues, so the callout re-renders when the amount, account or date changes. The edit's old
  // account, the Overpayment income's account and every income the edit also deletes are part of the overdraft.
  const plan = planFor(watch());
  const excessAccountId = plan != null && plan.excess.kind !== "none" ? plan.excess.excess.accountId : undefined;
  const overdraft = overdraftOf(plan);
  const flow = useTransferInFlow(
    [watch("accountId"), payment?.accountId, excessAccountId, ...(plan?.alsoDeleted.map((t) => t.accountId) ?? [])],
    overdraft?.account.id,
  );

  function validateAmount(value: string, values: FormValues) {
    const parsed = parseFloat(value);
    if (isNaN(parsed) || parsed < 0.01) {
      return "Enter at least 0.01";
    }
    const checked = splitFor(value, values.paidAt);
    const fitsEdit =
      payment != null &&
      canEditPayment({
        loan: choices[0],
        payments: loans.paymentsOf(choices[0].id),
        id: payment.id,
        next: { amount: parsed, createdAt: values.paidAt },
        today,
      });
    if (checked.unplaced <= 0 || fitsEdit) {
      return overdraftOf(planFor(values))?.message ?? true;
    }
    const hasExcess = excessOf(checked) > 0;
    if (hasExcess) {
      return true;
    }
    const most = formatAmount(checked.total);
    const date = dayjs(values.paidAt);
    if (checked.total < 0.01 && payment != null) {
      return `Already paid off by ${date.format("MMM D")}`;
    }
    return date.isSame(dayjs(), "day")
      ? `More than the ${most} still owed`
      : `The most you can pay on ${date.format("MMM D")} is ${most}`;
  }

  // A new date can put the amount over the limit and a new account can change the overdraft check; say so right
  // away.
  function revalidateAmount() {
    const amount = getValues("amount");
    setValue("amount", amount, { shouldValidate: true, shouldTouch: amount !== "" });
  }

  function payInFull() {
    setValue("amount", split.total.toFixed(2), { shouldValidate: true, shouldDirty: true });
  }

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = splitFor(values.amount, values.paidAt);
      const paidAt = stampPickedDay(values.paidAt, payment?.createdAt);
      setSavedSplit(saved);
      if (payment) {
        await loans.updatePayment(payment.id, {
          loanId: choices[0].id,
          accountId: values.accountId,
          amount: parseFloat(values.amount),
          paidAt,
        });
      } else {
        const payments = saved.parts
          .filter(({ share }) => share >= 0.01)
          .map(({ loan, share }) => ({
            loanId: loan.id,
            accountId: values.accountId,
            amount: share,
            paidAt,
          }));
        const savedExcess = excessOf(saved);
        await loans.recordPayments(
          payments,
          savedExcess > 0 ? { amount: savedExcess, category: OVERPAYMENT_CATEGORY } : undefined
        );
      }
      allowLeave();
      router.back();
    } catch (e) {
      setSavedSplit(undefined);
      logFailure(e, isEditing ? "Update payment failed" : "Record payment failed");
      alertFailure(isEditing ? "Save failed" : "Payment failed", e);
    }
  });

  function confirmDelete() {
    if (!payment) {
      return;
    }
    const plan = loans.paymentRemovalPlan(payment.id);
    const message = deletePaymentMessage({
      payment,
      excess: plan.excess,
      others: plan.others,
      borrower: choices[0].borrower,
      accountNameOf: nameOf,
    });
    Alert.alert("Delete this payment?", message, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await loans.deletePayment(payment.id);
            allowLeave();
            router.back();
          } catch (e) {
            logFailure(e, "Delete payment failed");
            alertFailure("Delete failed", e);
          }
        },
      },
    ]);
  }

  const splitAction = choices.length > 1
    ? { label: "Save", onPress: onSubmit, isDisabled: !isValid, isLoading: isSubmitting }
    : undefined;

  return (
    <>
      <AppFormHeader
        title={isEditing ? "Edit payment" : "Record payment"}
        subtitle={choices[0].borrower}
        action={splitAction}
      />

      <AppFormScrollView
        contentContainerClassName="px-5 pb-5"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Controller
          control={control}
          name="amount"
          rules={{ validate: validateAmount }}
          render={({ field: { value, onChange, onBlur }, fieldState }) => {
            const notices = plan
              ? paymentEditNotices({ plan, borrower: choices[0].borrower, accountNameOf: nameOf })
              : [];
            const isNoticeShown =
              notices.length > 0 && (fieldState.error == null || fieldState.error.message === overdraft?.message);
            return (
              <>
                <AppTextInput
                  autoFocus={!isEditing}
                  label="Amount (₱)"
                  isAmount
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  placeholder="0.00"
                  error={overdraftFieldError({
                    fieldError: fieldState.error?.message,
                    overdraftMessage: overdraft?.message,
                    isShown: fieldState.isTouched || overdraft != null || (split.unplaced > 0 && excess === 0),
                  })}
                />
                <ShortfallCallout
                  fieldError={fieldState.error?.message}
                  overdraft={overdraft}
                  surface="receive"
                  receipt={flow.receipt}
                  onPress={(o, sourceId) => flow.transferIn(o, sourceId)}
                />
                {isNoticeShown && (
                  <View className="gap-1">
                    {notices.map(({ tone, title, subtitle }, i) => (
                      <PaymentCallout
                        key={title}
                        tone={tone}
                        title={title}
                        subtitle={subtitle}
                        testID={i === 0 ? "loan-pay-notice" : `loan-pay-notice-${i + 1}`}
                      />
                    ))}
                  </View>
                )}
              </>
            );
          }}
        />
        {excess > 0 && (
          <PaymentCallout
            tone="positive"
            title={`${formatAmount(excess)} more than owed`}
            subtitle={`Saved as ${OVERPAYMENT_CATEGORY} income`}
            testID="loan-pay-excess"
          />
        )}
        {split.total >= 0.01 && (
          <TouchableOpacity
            onPress={payInFull}
            className="min-h-[44px] justify-center self-start mb-1"
            accessibilityRole="button"
            accessibilityLabel={`Pay in full, ${formatAmount(split.total)}`}
          >
            <AppText variant="body-bold" className="text-secondary">
              {`Pay in full · ${formatAmount(split.total)}`}
            </AppText>
          </TouchableOpacity>
        )}
        {choices.length > 1 && <LoanSplitPreview parts={split.parts} />}

        <Controller
          control={control}
          name="accountId"
          render={({ field: { value } }) => (
            <AppSelectField
              label="Paid into"
              value={accounts.find((a) => a.id === value)?.name ?? ""}
              placeholder="Choose account"
              onPress={() => accountSheetRef.current?.present()}
            />
          )}
        />

        <Controller
          control={control}
          name="paidAt"
          render={({ field: { value, onChange } }) => (
            <AppDateField
              label="Date"
              value={value}
              onChange={(iso) => {
                onChange(iso);
                revalidateAmount();
              }}
              minimumDate={dayjs(choices[0].lentAt).startOf("day").toDate()}
              maximumDate={new Date()}
            />
          )}
        />

        <AppButton
          label={isEditing ? "Save changes" : "Record payment"}
          onPress={onSubmit}
          disabled={!isValid}
          loading={isSubmitting}
          className="mt-4"
        />
        {isEditing && (
          <AppButton label="Delete payment" variant="destructive" onPress={confirmDelete} className="mt-3" />
        )}

        <View className="h-8" />
      </AppFormScrollView>

      <Controller
        control={control}
        name="accountId"
        render={({ field: { value, onChange } }) => (
          <AccountPickerSheet
            ref={accountSheetRef}
            title="Paid into"
            options={depositAccounts}
            value={value}
            onChange={(accountId) => {
              onChange(accountId);
              revalidateAmount();
            }}
          />
        )}
      />
    </>
  );
}

function MissingState({ message }: { message: string }) {
  return (
    <SafeAreaView className="flex-1 bg-background items-center justify-center px-8 gap-4">
      <Feather name="inbox" size={40} color={colors.textMuted} />
      <AppText variant="meta" className="text-center">{message}</AppText>
      <AppButton label="Back" variant="tonal" onPress={() => router.back()} />
    </SafeAreaView>
  );
}

interface ScreenProps {
  loanId?: string;
  borrower?: string;
  paymentId?: string;
}

function PaymentScreen({ loanId, borrower, paymentId }: ScreenProps) {
  const loans = useLoans();
  // Resolved once, on open: saving can settle a loan and deleting removes the payment, and the screen shouldn't
  // swap to "no longer exists" while it animates away.
  const [target] = useState(() => {
    const loanIds = loanId
      ? [loanId]
      : orderBy(
          loans.loans.filter((l) => l.borrower === borrower && loans.summaries[l.id]?.isSettled !== true),
          "lentAt",
          "asc"
        ).map(({ id }) => id);
    const payment =
      paymentId && loanId ? loans.paymentsOf(loanId).find(({ id }) => id === paymentId) : undefined;
    return { loanIds, payment };
  });
  const choices = useMemo(
    () => orderBy(loans.loans.filter(({ id }) => target.loanIds.includes(id)), "lentAt", "asc"),
    [loans.loans, target.loanIds]
  );

  if (choices.length === 0) {
    return <MissingState message={loanId ? "This loan no longer exists." : "No active loans for this person."} />;
  }

  if (paymentId && !target.payment) {
    return <MissingState message="This payment no longer exists." />;
  }

  return (
    <SafeAreaView className="flex-1 bg-background">
      <PaymentForm choices={choices} payment={target.payment} />
    </SafeAreaView>
  );
}

// Record a repayment: `id` for one loan, or `borrower` to split it across that person's active loans. With
// `paymentId` (and `id`) it edits that payment instead.
export default function RecordPaymentScreen() {
  const { id, borrower, paymentId } = useLocalSearchParams<{ id?: string; borrower?: string; paymentId?: string }>();
  const loans = useLoans();
  const accounts = useAccounts();

  if (loans.isLoading || accounts.isLoading) {
    return (
      <SafeAreaView className="flex-1 bg-background">
        <LoadingState />
      </SafeAreaView>
    );
  }

  return <PaymentScreen loanId={id} borrower={borrower} paymentId={paymentId} />;
}
