import React, { useState } from "react";
import { Alert } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import Feather from "@expo/vector-icons/Feather";
import { Controller } from "react-hook-form";
import { useAppForm } from "@/utils/useAppForm";
import { useUpdateEffect } from "@/utils/useUpdateEffect";
import { useAccounts } from "@/context/AccountContext";
import { useTransferTemplates } from "@/context/TransferTemplateContext";
import { useTransferIn } from "@/context/TransferInContext";
import { AccountField } from "@/components/AccountField";
import { ShortfallCallout } from "@/components/accounts/ShortfallCallout";
import { TransferTemplateChips } from "@/components/TransferTemplateChips";
import { AppButton } from "@/components/ui/AppButton";
import { AppDateField } from "@/components/ui/AppDateField";
import { AppDisclosureCard } from "@/components/ui/AppDisclosureCard";
import { AppFormHeader } from "@/components/ui/AppFormHeader";
import { AppFormScrollView } from "@/components/ui/AppFormScrollView";
import { AppText } from "@/components/ui/AppText";
import { AppTextInput } from "@/components/ui/AppTextInput";
import { LoadingState } from "@/components/ui/LoadingState";
import { TRANSFER_CATEGORY } from "@/constants/categories";
import { colors } from "@/constants/theme";
import { useDiscardGuard } from "@/utils/useDiscardGuard";
import { alertFailure } from "@/utils/accounts/alertFailure";
import { logFailure } from "@/utils/accounts/logFailure";
import { customTransferNote } from "@/utils/accounts/customTransferNote";
import { stampPickedDay } from "@/utils/dates/stampPickedDay";
import { formatIncomeHint } from "@/utils/accounts/formatIncomeHint";
import { formatIncomeSummary } from "@/utils/accounts/formatIncomeSummary";
import { parseOptionalAmount } from "@/utils/accounts/parseOptionalAmount";
import { validateOptionalAmount } from "@/utils/accounts/validateOptionalAmount";
import { transferInFromId } from "@/utils/accounts/transferInFromId";
import { validateTransferAmount } from "@/utils/accounts/validateTransferAmount";
import { overdraftFieldError } from "@/utils/accounts/overdraftFieldError";
import { sourceBalances } from "@/utils/accounts/sourceBalances";
import { useTransferInFlow } from "@/utils/accounts/useTransferInFlow";
import { transferSaveBlocker } from "@/utils/accounts/transferSaveBlocker";
import { canSaveTransferTemplate } from "@/utils/accounts/canSaveTransferTemplate";
import type { Account, AccountTransaction, TransferInput, TransferTemplate } from "@/types";

interface TransferFormValues {
  fromId: string;
  toId: string;
  amount: string;
  fee: string;
  income: string;
  incomeAccountId: string; // "" = same as To
  note: string;
  date: string; // ISO
}

interface TransferParts {
  from: AccountTransaction | undefined;
  to: AccountTransaction | undefined;
  // The From side, or the To side when the From account was deleted.
  main: AccountTransaction;
  fee: AccountTransaction | undefined;
  income: AccountTransaction | undefined;
}

// The rows one transfer wrote: both sides, plus any fee or income recorded with it.
function findTransfer(transactions: AccountTransaction[], accounts: Account[], transferId: string): TransferParts | null {
  const rows = transactions.filter((t) => t.transferId === transferId);
  const sides = rows.filter((t) => t.kind === "transfer");
  const isCredit = (t: AccountTransaction) => accounts.find((a) => a.id === t.accountId)?.type === "credit";
  const from = sides.find((t) => t.amount < 0 && !isCredit(t));
  const to = sides.find((t) => t !== from);
  const main = from ?? to;
  if (!main) {
    return null;
  }
  return {
    from,
    to,
    main,
    fee: rows.find((t) => t.kind === "fee"),
    income: rows.find((t) => t.kind === "income"),
  };
}

export default function TransferScreen() {
  const { id, accountId, toAccountId, fromAccountId, amount, transferInId } = useLocalSearchParams<{
    id?: string;
    accountId?: string;
    toAccountId?: string;
    fromAccountId?: string;
    amount?: string;
    transferInId?: string;
  }>();
  const isTransferIn = toAccountId != null;
  const accounts = useAccounts();
  const isEditing = id != null;
  const parts = id != null ? findTransfer(accounts.transactions, accounts.accounts, id) : null;
  const sources = accounts.activeAccounts.filter((a) => a.type !== "credit");
  const sourceList = sourceBalances(accounts.activeAccounts, accounts.getBalance);
  const transferInCtx = useTransferIn();
  const [isIncomeOpen, setIsIncomeOpen] = useState(parts?.income != null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const { templates } = useTransferTemplates();
  const [appliedTemplateId, setAppliedTemplateId] = useState("");

  function toFormValues(): TransferFormValues {
    if (parts) {
      const { from, to, main, fee, income } = parts;
      const toId = to?.accountId ?? "";
      const note = customTransferNote(main.note, accounts.nameOf(from?.accountId ?? ""), accounts.nameOf(toId)) ?? "";
      return {
        fromId: from?.accountId ?? "",
        toId,
        amount: Math.abs(main.amount).toString(),
        fee: fee ? Math.abs(fee.amount).toString() : "",
        income: income ? income.amount.toString() : "",
        incomeAccountId: income && income.accountId !== toId ? income.accountId : "",
        note,
        date: main.createdAt,
      };
    }
    const account = accounts.accounts.find((a) => a.id === accountId);
    const isSource = account == null || account.type !== "credit";
    const from = toAccountId
      ? transferInFromId({ toAccountId, fromAccountId, sources: sourceList })
      : isSource ? account?.id ?? sources[0]?.id ?? "" : sources[0]?.id ?? "";
    const to = toAccountId ?? (isSource ? accounts.activeAccounts.find((a) => a.id !== from)?.id ?? "" : account.id);
    return {
      fromId: from,
      toId: to,
      amount: amount ?? "",
      fee: "",
      income: "",
      incomeAccountId: "",
      note: "",
      date: new Date().toISOString(),
    };
  }

  const {
    control,
    handleSubmit,
    reset,
    watch,
    setValue,
    getValues,
    trigger,
    formState: { isValid, isSubmitting, isDirty },
  } = useAppForm<TransferFormValues>({
    mode: "onChange",
    defaultValues: toFormValues(),
  });
  const { allowLeave } = useDiscardGuard(isDirty);
  const fromId = watch("fromId");
  const toId = watch("toId");
  const amountValue = watch("amount");
  const feeValue = watch("fee");
  const incomeText = watch("income");
  const destinations = accounts.activeAccounts.filter((a) => a.id !== fromId);
  const isCreditAccount = (targetId: string) => accounts.accounts.find((a) => a.id === targetId)?.type === "credit";
  const toAccount = accounts.accounts.find((a) => a.id === toId);
  const isBillPayment = toAccount?.type === "credit";
  const canEarnIncome = !isBillPayment;
  const incomeValue = parseOptionalAmount(incomeText);
  const incomeSummaryClassName = isNaN(incomeValue) ? "text-overdue" : incomeValue > 0 ? "text-secondary" : "text-textMuted";
  const incomeAccountId = watch("incomeAccountId") || toId;
  const isIncomeToDestination = incomeAccountId === toId;
  const incomeHint = toAccount && isIncomeToDestination ? formatIncomeHint(toAccount.name, amountValue, incomeValue) : null;
  // Money can't move in or out of an archived account, so one left on an existing transfer blocks saving it.
  const archivedAccount = [fromId, toId, incomeValue > 0 ? incomeAccountId : ""]
    .map((targetId) => accounts.accounts.find((a) => a.id === targetId))
    .find((account) => account?.archivedAt != null);
  const title = isBillPayment
    ? isEditing ? "Edit bill payment" : `Pay ${toAccount.name} bill`
    : isEditing ? "Edit transfer" : "Transfer";
  const submitLabel = isEditing ? "Save changes" : isBillPayment ? "Pay bill" : "Transfer";

  React.useEffect(() => {
    if (!accounts.isLoading) {
      // A plain reset drops the field rules, so the trigger below would validate nothing
      reset(toFormValues(), { keepFieldsRef: true });
      if (amount || isEditing) {
        trigger("amount");
      }
    }
  }, [accounts.isLoading]);

  useUpdateEffect(() => {
    if (!isSaved && getValues("amount") !== "") {
      trigger("amount");
    }
  }, [accounts.transactions]);

  // Editing swaps out the saved rows, so the destination's credit counts as well as the source's debit.
  function amountOverdraft({ fromId: from, toId: to, amount: value, fee, income, incomeAccountId: incomeTo }: TransferFormValues) {
    const n = parseFloat(value);
    if (isNaN(n) || n < 0.01) {
      return undefined;
    }
    return accounts.overdraftError(
      [
        { accountId: from, amount: -(n + (parseOptionalAmount(fee) || 0)) },
        { accountId: to, amount: n },
        { accountId: incomeTo || to, amount: parseOptionalAmount(income) || 0 },
      ],
      id != null ? (t) => t.transferId === id : undefined
    );
  }
  const overdraft = isSaved ? undefined : amountOverdraft(getValues());
  const flow = useTransferInFlow(
    [fromId, toId, parts?.from?.accountId, parts?.to?.accountId, parts?.income?.accountId],
    overdraft?.account.id
  );
  const saveHint = transferSaveBlocker({
    archivedAccountName: archivedAccount?.name,
    sourceCount: sources.length,
    destinationCount: destinations.length,
    fromId,
    toId,
    amount: amountValue,
    fee: feeValue,
    income: incomeText,
    canEarnIncome,
  });

  const onSubmit = handleSubmit(async (data) => {
    const input: TransferInput = {
      fromId: data.fromId,
      toId: data.toId,
      amount: parseFloat(data.amount),
      fee: parseOptionalAmount(data.fee),
      income: parseOptionalAmount(data.income),
      incomeAccountId: data.incomeAccountId || data.toId,
      note: data.note.trim() || null,
      createdAt: stampPickedDay(data.date, parts?.main.createdAt),
    };
    try {
      if (id != null) {
        await accounts.updateTransfer(id, input);
      } else {
        await accounts.transfer(input);
        if (transferInId != null) {
          transferInCtx.complete(transferInId, { fromAccountId: input.fromId, toAccountId: input.toId, amount: input.amount });
        }
      }
      setIsSaved(true);
      allowLeave();
      router.back();
    } catch (e) {
      logFailure(e, isEditing ? "Update transfer failed" : "Transfer failed");
      alertFailure(isEditing ? "Save failed" : "Transfer failed", e);
    }
  });

  function applyTemplate(template: TransferTemplate) {
    const templateFromId = sources.some((a) => a.id === template.fromId) ? template.fromId : "";
    const templateToId =
      accounts.activeAccounts.some((a) => a.id === template.toId) && template.toId !== templateFromId ? template.toId : "";
    const hasIncome = !isCreditAccount(templateToId) && template.income > 0;
    const templateIncomeAccountId =
      template.incomeAccountId && sources.some((a) => a.id === template.incomeAccountId) ? template.incomeAccountId : "";
    const options = { shouldDirty: true, shouldValidate: true };
    setValue("fromId", templateFromId, options);
    setValue("toId", templateToId, options);
    setValue("amount", String(template.amount), options);
    setValue("fee", template.fee > 0 ? String(template.fee) : "", options);
    setValue("income", hasIncome ? String(template.income) : "", options);
    setValue("incomeAccountId", templateIncomeAccountId, options);
    setValue("note", template.note ?? "", options);
    trigger();
    setIsIncomeOpen(hasIncome);
    setAppliedTemplateId(template.id);
  }

  function saveAsTemplate() {
    const { fromId: from, toId: to, amount: value, fee, income, incomeAccountId: incomeTo, note } = getValues();
    router.push({
      pathname: "/transfer-templates/edit",
      params: { fromId: from, toId: to, amount: value, fee, income, incomeAccountId: incomeTo, note },
    });
  }

  function confirmDelete() {
    if (id == null) {
      return;
    }
    const transferId = id;
    Alert.alert(
      isBillPayment ? "Delete payment?" : "Delete transfer?",
      isBillPayment
        ? "This payment and any fee recorded with it are removed, and both balances restored."
        : "Both sides of this transfer and any fee or income recorded with it are removed, and the balances restored.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            // Keeps the form up while the screen closes, instead of flashing "no longer exists".
            setIsDeleting(true);
            try {
              await accounts.deleteTransfer(transferId);
              allowLeave();
              router.back();
            } catch (e) {
              setIsDeleting(false);
              logFailure(e, "Delete transfer failed");
              alertFailure("Delete failed", e);
            }
          },
        },
      ]
    );
  }

  if (isEditing && accounts.isLoading) {
    return (
      <SafeAreaView className="flex-1 bg-background">
        <LoadingState />
      </SafeAreaView>
    );
  }

  if (isEditing && !parts && !isDeleting) {
    return (
      <SafeAreaView className="flex-1 bg-background items-center justify-center px-8 gap-4">
        <Feather name="inbox" size={40} color={colors.textMuted} />
        <AppText variant="meta" className="text-center">This transfer no longer exists.</AppText>
        <AppButton label="Back" variant="tonal" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-background">
      <AppFormHeader title={title} />

      <AppFormScrollView
        contentContainerClassName="px-5 pb-5"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {!isEditing && (
          <TransferTemplateChips
            templates={templates}
            appliedId={appliedTemplateId}
            onApply={applyTemplate}
            onManage={() => router.push("/transfer-templates")}
          />
        )}
        {sources.length === 0 ? (
          <AppText variant="meta" className="mb-3">
            Add a debit or cash account to transfer money from.
          </AppText>
        ) : (
          <Controller
            control={control}
            name="fromId"
            rules={{ required: true, deps: "amount" }}
            render={({ field: { value, onChange } }) => (
              <AccountField
                label="From"
                options={sources}
                value={value}
                onChange={(picked) => {
                  onChange(picked);
                  if (picked === getValues("toId")) {
                    setValue("toId", "", { shouldValidate: true });
                  }
                }}
              />
            )}
          />
        )}
        {destinations.length === 0 ? (
          <AppText variant="meta" className="mb-3">
            Add another account to transfer to.
          </AppText>
        ) : (
          <Controller
            control={control}
            name="toId"
            rules={{ required: true, validate: (v, values) => v !== values.fromId, deps: "amount" }}
            render={({ field: { value, onChange } }) => (
              <AccountField
                label="To"
                options={destinations}
                value={value}
                onChange={(picked) => {
                  onChange(picked);
                  if (isCreditAccount(picked)) {
                    setValue("income", "", { shouldValidate: true });
                  }
                }}
              />
            )}
          />
        )}
        <Controller
          control={control}
          name="amount"
          rules={{
            validate: (v, values) => {
              const n = validateTransferAmount(v);
              if (n !== true) {
                return n;
              }
              return amountOverdraft(values)?.message ?? true;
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
                  overdraftMessage: overdraft?.message,
                  isShown: fieldState.isTouched || overdraft != null,
                })}
                testID="transfer-amount-input"
              />
              <ShortfallCallout
                fieldError={fieldState.error?.message}
                overdraft={overdraft}
                surface={overdraft?.account.id === toId ? "receive" : "transfer"}
                receipt={flow.receipt}
                transferForm={{ fromId, toId, isTransferIn }}
                onPress={(o, sourceId) => flow.transferIn(o, sourceId)}
              />
            </>
          )}
        />
        <Controller
          control={control}
          name="date"
          render={({ field: { value, onChange } }) => (
            <AppDateField label="Date" value={value} onChange={onChange} maximumDate={new Date()} />
          )}
        />
        <Controller
          control={control}
          name="fee"
          rules={{ validate: validateOptionalAmount, deps: "amount" }}
          render={({ field: { value, onChange, onBlur }, fieldState }) => (
            <AppTextInput
              label="Transfer fee (₱)"
              isAmount
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              placeholder="Optional, deducted from From"
              error={fieldState.isTouched ? fieldState.error?.message : undefined}
            />
          )}
        />
        {canEarnIncome && (
          <AppDisclosureCard
            title="Income"
            description="Earned on this transfer, like a cash-out fee"
            summary={formatIncomeSummary(incomeValue)}
            summaryClassName={incomeSummaryClassName}
            isOpen={isIncomeOpen}
            onToggle={setIsIncomeOpen}
          >
            <Controller
              control={control}
              name="income"
              rules={{ validate: validateOptionalAmount, deps: "amount" }}
              render={({ field: { value, onChange, onBlur }, fieldState }) => (
                <AppTextInput
                  label="Amount earned (₱)"
                  isAmount
                  value={value}
                  onChangeText={onChange}
                  onBlur={onBlur}
                  placeholder="0.00"
                  error={fieldState.isTouched ? fieldState.error?.message : undefined}
                />
              )}
            />
            <Controller
              control={control}
              name="incomeAccountId"
              rules={{ deps: "amount" }}
              render={({ field: { value, onChange } }) => (
                <AccountField label="Deposit to" options={sources} value={value || toId} onChange={onChange} />
              )}
            />
            <AppText variant="meta" className="mt-3">
              {`Saved as ${TRANSFER_CATEGORY} income`}
            </AppText>
            {incomeHint && (
              <AppText variant="meta" className="mt-1">
                {incomeHint}
              </AppText>
            )}
          </AppDisclosureCard>
        )}
        <Controller
          control={control}
          name="note"
          render={({ field: { value, onChange, onBlur } }) => (
            <AppTextInput
              label="Note"
              value={value}
              onChangeText={onChange}
              onBlur={onBlur}
              placeholder="Optional"
              maxLength={100}
            />
          )}
        />
        <AppButton
          label={submitLabel}
          onPress={onSubmit}
          disabled={!isValid || saveHint != null || overdraft != null}
          loading={isSubmitting}
          className="mt-4"
          testID="transfer-submit-button"
        />
        {saveHint && (
          <AppText variant="meta" className="text-center mt-2" testID="transfer-save-hint">
            {saveHint}
          </AppText>
        )}
        {!isEditing && canSaveTransferTemplate(accounts.activeAccounts) && (
          <AppButton
            label="Save as template"
            variant="tonal"
            onPress={saveAsTemplate}
            className="mt-3"
            testID="transfer-template-button"
          />
        )}
        {isEditing && (
          <AppButton
            label={isBillPayment ? "Delete payment" : "Delete transfer"}
            variant="destructive"
            onPress={confirmDelete}
            className="mt-3"
          />
        )}
      </AppFormScrollView>
    </SafeAreaView>
  );
}
