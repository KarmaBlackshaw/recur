import React, { useMemo, useRef } from "react";
import { maxBy } from "@/utils/collections";
import { View, Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Controller } from "react-hook-form";
import { useAppForm } from "@/utils/useAppForm";
import { CategoryBottomSheet, CategoryBottomSheetRef } from "@/components/CategoryBottomSheet";
import { AccountPickerSheet, AccountPickerSheetRef } from "@/components/AccountPickerSheet";
import { ShortfallCallout } from "@/components/accounts/ShortfallCallout";
import { useAccounts } from "@/context/AccountContext";
import { useLoans } from "@/context/LoanContext";
import { AppButton } from "@/components/ui/AppButton";
import { AppDateField } from "@/components/ui/AppDateField";
import { AppFormHeader } from "@/components/ui/AppFormHeader";
import { AppFormScrollView } from "@/components/ui/AppFormScrollView";
import { AppSelectField } from "@/components/ui/AppSelectField";
import { AppText } from "@/components/ui/AppText";
import { AppTextInput } from "@/components/ui/AppTextInput";
import { CASH_ACCOUNT_ID } from "@/constants/accounts";
import { useDiscardGuard } from "@/utils/useDiscardGuard";
import { alertFailure } from "@/utils/accounts/alertFailure";
import { logFailure } from "@/utils/accounts/logFailure";
import { overdraftFieldError } from "@/utils/accounts/overdraftFieldError";
import { useTransferInFlow } from "@/utils/accounts/useTransferInFlow";
import { loanIncomeRoute } from "@/utils/loans/loanIncomeRoute";
import { stampPickedDay } from "@/utils/dates/stampPickedDay";
import { leaveAfterSave } from "@/utils/navigation/leaveAfterSave";
import { guessAccount } from "@/utils/sms/guessAccount";
import { parseTransactionSms } from "@/utils/sms/parseTransactionSms";
import type { AccountTransaction } from "@/types";
import dayjs from "dayjs";

const AMOUNT_HINT = "Enter an amount to save";
const CATEGORY_HINT = "Pick a category to save";

interface IncomeFormValues {
  receivedAt: string;
  amount: string;
  category: string;
  accountId: string;
  notes: string;
}

export default function AddIncomeScreen() {
  // sms: a bank or e-wallet SMS shared into Recur, read into the form
  const { id, sms, from } = useLocalSearchParams<{ id?: string; sms?: string; from?: string }>();
  const shared = useMemo(() => (sms && !id ? parseTransactionSms(sms) : null), [sms, id]);
  const { accounts, activeAccounts, transactions, isLoading, overdraftError, addIncome, updateIncome, deleteIncome } =
    useAccounts();
  const loans = useLoans();
  const incomes = transactions.filter((t) => t.kind === "income");
  const editingIncome = id ? incomes.find((t) => t.id === id) : undefined;
  const isEditing = editingIncome != null;
  // Transfer and loan income ride on their own forms, so a new entry defaults from the last one typed in here.
  const lastIncome = maxBy(incomes.filter((t) => t.transferId == null && t.loanId == null), "createdAt");
  const categorySheetRef = useRef<CategoryBottomSheetRef>(null);
  const accountSheetRef = useRef<AccountPickerSheetRef>(null);

  const depositAccounts = activeAccounts.filter((a) => a.type !== "credit");

  // An income already in an archived account keeps it when edited; new income only defaults to accounts in use.
  function toKnownAccountId(accountId: string | undefined, canBeArchived: boolean) {
    const pool = canBeArchived ? accounts.filter((a) => a.type !== "credit") : depositAccounts;
    return accountId && pool.some((a) => a.id === accountId) ? accountId : CASH_ACCOUNT_ID;
  }

  function toFormValues(income?: AccountTransaction): IncomeFormValues {
    if (income) {
      return {
        receivedAt: income.createdAt,
        amount: income.amount.toString(),
        category: income.category ?? "Salary",
        accountId: toKnownAccountId(income.accountId, true),
        notes: income.note ?? "",
      };
    }
    return {
      receivedAt: dayjs(shared?.day ?? undefined).startOf("day").toISOString(),
      amount: shared?.amount?.toString() ?? "",
      category: lastIncome?.category ?? "Salary",
      accountId: toKnownAccountId((shared ? guessAccount(shared, depositAccounts) : null) ?? lastIncome?.accountId, false),
      notes: shared?.counterparty ? `From ${shared.counterparty}` : "",
    };
  }

  const {
    control,
    handleSubmit,
    reset,
    getValues,
    trigger,
    watch,
    formState: { errors, isDirty, isValid, isSubmitting },
  } = useAppForm<IncomeFormValues>({
    mode: "onChange",
    defaultValues: toFormValues(editingIncome),
  });
  const { allowLeave } = useDiscardGuard(isDirty);

  React.useEffect(() => {
    if (!isLoading) {
      reset(toFormValues(editingIncome));
    }
  }, [isLoading, editingIncome?.id]);

  React.useEffect(() => {
    if (getValues("amount")) {
      trigger("amount");
    }
  }, [transactions]);

  // Loan income has no form of its own: it opens its loan or borrower. Wait for the repayments, or a multi-loan one
  // would land on a single loan.
  React.useEffect(() => {
    if (isLoading || loans.isLoading || editingIncome?.loanId == null) {
      return;
    }
    const route = loanIncomeRoute({ transaction: editingIncome, repayments: loans.repayments });
    if (route != null) {
      router.replace(route);
    }
  }, [isLoading, loans.isLoading, editingIncome?.id]);

  function amountOverdraft(amount: string) {
    if (!isEditing) {
      return undefined;
    }
    return overdraftError([{ accountId: getValues("accountId"), amount: parseFloat(amount) }], (t) => t.id === id);
  }

  // The edit's old account is part of the overdraft when the income moves or shrinks.
  const overdraft = amountOverdraft(watch("amount"));
  const flow = useTransferInFlow([watch("accountId"), editingIncome?.accountId], overdraft?.account.id);

  // Names what keeps Save disabled, in the order the fields appear. Category empties when Manage deletes it.
  // An overdraft is not an amount to fix: the ShortfallCallout is its only message, so with nothing else blocking
  // there is no hint and Save stays disabled.
  const isAmountOk = !errors.amount || errors.amount.message === overdraft?.message;
  const isCategoryBlocking = watch("amount").trim() !== "" && isAmountOk && watch("category") === "";
  let saveHint: string | undefined = AMOUNT_HINT;
  if (isCategoryBlocking) {
    saveHint = CATEGORY_HINT;
  } else if (overdraft != null) {
    saveHint = undefined;
  }

  const onSubmit = handleSubmit(async (data) => {
    const input = {
      accountId: data.accountId,
      amount: parseFloat(data.amount),
      category: data.category,
      note: data.notes.trim() || null,
      receivedAt: stampPickedDay(data.receivedAt, editingIncome?.createdAt),
    };

    try {
      if (isEditing && id) {
        await updateIncome(id, input);
      } else {
        await addIncome(input);
      }
      allowLeave();
      leaveAfterSave({ from, isEditing, isRecurring: false, date: data.receivedAt });
    } catch (error) {
      logFailure(error);
      alertFailure("Save failed", error);
    }
  });

  function handleDelete() {
    if (!id) {
      return;
    }
    Alert.alert("Delete income?", "This removes it and updates the account balance.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          try {
            await deleteIncome(id);
            allowLeave();
            router.back();
          } catch (error) {
            logFailure(error);
            alertFailure("Delete failed", error);
          }
        },
      },
    ]);
  }

  // An edit link shows no form until both contexts load: it may turn out to be loan income, which has none.
  if ((id != null && (isLoading || loans.isLoading)) || editingIncome?.loanId != null) {
    return <SafeAreaView className="flex-1 bg-background" />;
  }

  return (
    <SafeAreaView className="flex-1 bg-background">
      <AppFormHeader
        title={isEditing ? "Edit income" : "Add income"}
        action={{
          label: "Save",
          onPress: onSubmit,
          isDisabled: !isValid || isLoading,
          isLoading: isSubmitting,
          accessibilityHint: isValid ? undefined : saveHint,
        }}
      />

      <AppFormScrollView
        contentContainerClassName="px-5 pb-5"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Controller
          control={control}
          name="receivedAt"
          render={({ field: { value, onChange } }) => (
            <AppDateField label="Received date" value={value} onChange={onChange} maximumDate={new Date()} />
          )}
        />

        <Controller
          control={control}
          name="amount"
          rules={{
            required: "Enter an amount",
            validate: (v) => {
              const n = parseFloat(v);
              if (isNaN(n) || n < 0.01) {
                return "Must be ≥ 0.01";
              }
              return amountOverdraft(v)?.message ?? true;
            },
          }}
          render={({ field: { value, onChange, onBlur }, fieldState }) => (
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
                  isShown: fieldState.isTouched || overdraft != null,
                })}
              />
              <ShortfallCallout
                fieldError={fieldState.error?.message}
                overdraft={overdraft}
                surface="receive"
                receipt={flow.receipt}
                onPress={(o, sourceId) => flow.transferIn(o, sourceId)}
              />
            </>
          )}
        />

        <Controller
          control={control}
          name="category"
          rules={{ required: true }}
          render={({ field: { value } }) => (
            <AppSelectField
              label="Category"
              value={value}
              placeholder="Pick a category"
              onPress={() => categorySheetRef.current?.present()}
            />
          )}
        />

        <Controller
          control={control}
          name="accountId"
          render={({ field: { value } }) => (
            <AppSelectField
              label="Deposit to"
              value={accounts.find((a) => a.id === value)?.name ?? "Cash"}
              onPress={() => accountSheetRef.current?.present()}
            />
          )}
        />

        <Controller
          control={control}
          name="notes"
          render={({ field: { value, onChange, onBlur } }) => (
            <AppTextInput
              label="Notes"
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              placeholder="e.g. October pay"
              multiline
              maxLength={200}
            />
          )}
        />

        <AppButton
          label={isEditing ? "Save changes" : "Save income"}
          onPress={onSubmit}
          disabled={!isValid || isLoading}
          loading={isSubmitting}
          accessibilityHint={isValid ? undefined : saveHint}
          className="mt-4"
        />
        {!isValid && saveHint != null && (
          <AppText variant="meta" className="text-center mt-2">{saveHint}</AppText>
        )}
        {isEditing && (
          <AppButton
            label="Delete income"
            variant="destructive"
            onPress={handleDelete}
            className="mt-3"
          />
        )}

        <View className="h-8" />
      </AppFormScrollView>

      {/* Needs the same rules as the Category field: react-hook-form keeps only the rules of the last Controller to register a name. */}
      <Controller
        control={control}
        name="category"
        rules={{ required: true }}
        render={({ field: { value, onChange } }) => (
          <CategoryBottomSheet
            ref={categorySheetRef}
            kind="income"
            value={value}
            onChange={onChange}
          />
        )}
      />
      <Controller
        control={control}
        name="accountId"
        render={({ field: { value, onChange } }) => (
          <AccountPickerSheet
            ref={accountSheetRef}
            title="Deposit to"
            options={depositAccounts}
            value={value}
            onChange={(accountId) => {
              onChange(accountId);
              if (getValues("amount")) {
                trigger("amount");
              }
            }}
          />
        )}
      />
    </SafeAreaView>
  );
}
