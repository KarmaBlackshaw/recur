import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Alert, View } from "react-native";
import { Controller } from "react-hook-form";
import { useAppForm } from "@/utils/useAppForm";
import dayjs from "dayjs";
import { useAccounts } from "@/context/AccountContext";
import { AccountPickerSheet, type AccountPickerSheetRef } from "@/components/AccountPickerSheet";
import { AppBottomSheet, CONTENT_HEIGHT_SNAP, type AppBottomSheetRef, type SheetFooter } from "@/components/ui/AppBottomSheet";
import { AppButton } from "@/components/ui/AppButton";
import { AppDateField } from "@/components/ui/AppDateField";
import { AppDetailRow } from "@/components/ui/AppDetailRow";
import { AppSelectField } from "@/components/ui/AppSelectField";
import { AppTextInput } from "@/components/ui/AppTextInput";
import { CASH_ACCOUNT_ID } from "@/constants/accounts";
import { alertFailure } from "@/utils/accounts/alertFailure";
import { ShortfallCallout } from "@/components/accounts/ShortfallCallout";
import {
  cardBillFormDefaults,
  type CardBillDraftValues,
  type CardBillPaymentValues,
} from "@/utils/accounts/cardBillFormDefaults";
import { cardBillOwed } from "@/utils/accounts/cardBillOwed";
import { cardBillPaymentText } from "@/utils/accounts/cardBillPaymentText";
import type { OverdraftError } from "@/utils/accounts/OverdraftError";
import { isBillCard } from "@/utils/accounts/isBillCard";
import { isPaymentRefusal } from "@/utils/accounts/isPaymentRefusal";
import { overdraftFieldError } from "@/utils/accounts/overdraftFieldError";
import { parseOptionalAmount } from "@/utils/accounts/parseOptionalAmount";
import { restoreCardBillDraft } from "@/utils/accounts/restoreCardBillDraft";
import { statementOverride } from "@/utils/accounts/statementOverride";
import { usePaymentOverdraft } from "@/utils/accounts/usePaymentOverdraft";
import { useTransferInReceipt } from "@/utils/accounts/useTransferInFlow";
import { validateStatementAmount } from "@/utils/accounts/validateStatementAmount";
import { billDates } from "@/utils/cardBills";
import { stampPickedDay } from "@/utils/dates/stampPickedDay";
import { formatAmount } from "@/utils/formatAmount";
import type { CardBill } from "@/types";

export interface CardBillDraft extends CardBillDraftValues {
  bill: { accountId: string; year: number; month: number };
  footer?: SheetFooter;
}

export interface CardBillSheetRef {
  present: (bill: CardBill, footer?: SheetFooter) => void;
  restore: (draft: CardBillDraft) => void;
}

interface Props {
  onTransferIn: (draft: CardBillDraft, overdraft: OverdraftError, sourceId: string) => void;
  onDismiss?: () => void;
  transferInId?: string | null;
}

interface BillFormValues {
  amount: string;
}

export const CardBillSheet = forwardRef<CardBillSheetRef, Props>(function CardBillSheet(
  { onTransferIn, onDismiss, transferInId },
  ref
) {
  const sheetRef = useRef<AppBottomSheetRef>(null);
  const sourceSheetRef = useRef<AccountPickerSheetRef>(null);
  const accounts = useAccounts();
  const sources = accounts.activeAccounts.filter((a) => a.type !== "credit");
  const defaultFromId = sources[0]?.id ?? CASH_ACCOUNT_ID;
  const [selected, setSelected] = useState<CardBill>();
  const [footer, setFooter] = useState<SheetFooter>();
  const [isOpen, setIsOpen] = useState(false);
  const [isStatementDirty, setIsStatementDirty] = useState(false);
  const [isAmountDirty, setIsAmountDirty] = useState(false);
  const {
    control,
    handleSubmit,
    reset,
    getValues,
    trigger,
    formState: { isValid, isSubmitting },
  } = useAppForm<BillFormValues>({ mode: "onChange", defaultValues: { amount: "" } });
  const payForm = useAppForm<CardBillPaymentValues>({
    mode: "onChange",
    defaultValues: { amount: "", paidAt: "", fromId: CASH_ACCOUNT_ID, fee: "", note: "" },
  });

  // Home's row can leave out what an older open bill still owes; the sheet always shows the full statement.
  const statementOf = (b: CardBill) =>
    accounts.getCardBills(b.year, b.month).find((s) => s.account.id === b.account.id) ?? b;
  const bill = selected && statementOf(selected);
  // A TBD bill owes ₱0 so it reads as paid: it takes a statement amount before it can be paid.
  const isPayable = bill != null && !bill.isPaid;
  // A payment on or before the cut-off counts in the statement itself. Once the cut-off has passed, "Paid on" starts
  // the day after it; while it is still ahead, it starts the day after the previous cut-off, so the payment stays
  // inside this bill's own cycle and pays it (paysBillEarly).
  const firstPayDay = (() => {
    if (!bill) {
      return undefined;
    }
    if (dayjs(bill.cutoff).isBefore(dayjs(), "day")) {
      return dayjs(bill.cutoff).add(1, "day").toDate();
    }
    if (!isBillCard(bill.account)) {
      return undefined;
    }
    const prev = dayjs(new Date(bill.year, bill.month, 1)).subtract(1, "month");
    const { cutoff } = billDates(bill.account.statementDay, bill.account.dueDay, prev.year(), prev.month());
    const start = dayjs(cutoff).add(1, "day");
    return start.isAfter(dayjs(), "day") ? new Date() : start.toDate();
  })();
  const fromId = payForm.watch("fromId");
  const fee = payForm.watch("fee");
  const sourceName = sources.find((a) => a.id === fromId)?.name ?? "";

  const overdraftFor = usePaymentOverdraft({
    isOpen,
    // The pay fields mount only once the bill is payable (e.g. after Save amount on a TBD bill), so re-check then too.
    resetKey: isPayable ? selected : undefined,
    accountId: fromId,
    fee,
    getAmount: () => payForm.getValues("amount"),
    revalidate: () => payForm.trigger("amount"),
  });
  const paymentText = payForm.watch("amount");
  const currentOverdraft = isPayable
    ? overdraftFor({ accountId: fromId, amount: paymentText, fee, paymentId: undefined })
    : undefined;
  const receipt = useTransferInReceipt(transferInId, [fromId], currentOverdraft?.account.id);

  useEffect(() => {
    if (isOpen) {
      trigger();
    }
  }, [isOpen, selected]);

  function openSheet(statement: CardBill, nextFooter: SheetFooter | undefined, values: CardBillDraftValues) {
    setSelected(statement);
    // A function given to a state setter runs as an updater, so wrap it.
    setFooter(() => nextFooter);
    reset({ amount: values.statement }, { keepFieldsRef: true });
    payForm.reset(values.payment, { keepFieldsRef: true });
    setIsStatementDirty(values.isStatementDirty);
    setIsAmountDirty(values.isAmountDirty);
    sheetRef.current?.present();
  }

  useImperativeHandle(ref, () => ({
    present: (next, nextFooter) => {
      const statement = statementOf(next);
      openSheet(statement, nextFooter, cardBillFormDefaults({ statement, defaultFromId, now: new Date() }));
    },
    restore: (draft) => {
      const { accountId, year, month } = draft.bill;
      const statement = accounts.getCardBills(year, month).find((s) => s.account.id === accountId);
      const account = accounts.accounts.find((a) => a.id === accountId);
      const values = restoreCardBillDraft({
        draft,
        account,
        statement,
        sourceIds: sources.map((a) => a.id),
        defaultFromId,
        now: new Date(),
      });
      if (!values || !statement) {
        return;
      }
      openSheet(statement, draft.footer, values);
    },
  }));

  // Until the payment is typed over, it follows the statement: what's left once the payments so far are taken off.
  function followStatement(statement: number | null) {
    if (!bill || isAmountDirty) {
      return;
    }
    payForm.setValue("amount", cardBillPaymentText(cardBillOwed(statement, bill)), { shouldValidate: true });
  }

  async function saveAmount(amount: number | null) {
    if (!bill) {
      return;
    }
    try {
      await accounts.setBillAmount(bill.account.id, bill.year, bill.month, amount);
      const saved = { ...bill, amount: amount ?? bill.estimate, isEstimate: amount == null };
      const { statement } = cardBillFormDefaults({ statement: saved, defaultFromId, now: new Date() });
      reset({ amount: statement }, { keepFieldsRef: true });
      trigger();
      setIsStatementDirty(false);
      followStatement(amount ?? bill.estimate);
    } catch (e) {
      console.error("Save bill amount failed", e);
      Alert.alert("Save failed", "Something went wrong. Please try again.");
    }
  }

  const onSave = handleSubmit(async ({ amount }) => {
    await saveAmount(parseFloat(amount));
  });

  async function payCard(
    cardId: string,
    { amount, paidAt, fromId: sourceId, fee: feeText, note }: CardBillPaymentValues,
    due: { year: number; month: number },
    override: number | undefined
  ) {
    try {
      await accounts.payCardBill({
        fromId: sourceId,
        toId: cardId,
        amount: parseFloat(amount),
        fee: parseOptionalAmount(feeText),
        income: 0,
        incomeAccountId: cardId,
        note: note.trim() || null,
        createdAt: paidAt,
        bill: due,
        statementAmount: override,
      });
    } catch (e) {
      if (!isPaymentRefusal(e)) {
        console.error("Card payment failed", e);
      }
      alertFailure("Payment failed", e);
    }
  }

  // Paying changes what the open sheet shows, so it runs once the sheet has closed.
  const onPay = payForm.handleSubmit((values) => {
    if (!bill) {
      return;
    }
    const override = statementOverride(getValues("amount"), bill);
    const cardId = bill.account.id;
    const due = { year: bill.year, month: bill.month };
    sheetRef.current?.dismiss(() => payCard(cardId, values, due, override));
  });

  function buildDraft(b: CardBill): CardBillDraft {
    return {
      bill: { accountId: b.account.id, year: b.year, month: b.month },
      footer,
      statement: getValues("amount"),
      isStatementDirty,
      payment: payForm.getValues(),
      isAmountDirty,
    };
  }

  return (
    <>
      <AppBottomSheet
        ref={sheetRef}
        title={bill ? `${bill.account.name} · ${dayjs(bill.dueDate).format("MMM D")} bill` : "Card bill"}
        snapPoints={CONTENT_HEIGHT_SNAP}
        scrollable
        keyboardBehavior="interactive"
        keyboardBlurBehavior="restore"
        onChange={(index) => setIsOpen(index >= 0)}
        onDismiss={onDismiss}
      >
        {bill ? (
          <View className="px-4 pb-4">
            <AppDetailRow label="Cut-off" value={dayjs(bill.cutoff).format("MMM D")} />
            <AppDetailRow label="Estimate" value={formatAmount(bill.estimate)} />
            <Controller
              control={control}
              name="amount"
              rules={{ validate: validateStatementAmount }}
              render={({ field: { value, onChange, onBlur }, fieldState }) => (
                <AppTextInput
                  label="Statement amount (₱)"
                  isAmount
                  value={value}
                  onChangeText={(text) => {
                    onChange(text);
                    setIsStatementDirty(true);
                    followStatement(validateStatementAmount(text) === true ? parseFloat(text) : null);
                  }}
                  onBlur={onBlur}
                  placeholder="0.00"
                  error={isStatementDirty || fieldState.isTouched ? fieldState.error?.message : undefined}
                  testID="card-bill-statement-input"
                />
              )}
            />
            {isPayable && (
              <View className="mt-2 border-t border-border pt-3">
                <Controller
                  control={payForm.control}
                  name="paidAt"
                  render={({ field: { value, onChange } }) => (
                    <AppDateField
                      label="Paid on"
                      value={value}
                      onChange={(iso) => onChange(stampPickedDay(iso))}
                      minimumDate={firstPayDay}
                      maximumDate={new Date()}
                    />
                  )}
                />
                <AppSelectField
                  label="Pay from"
                  value={sourceName}
                  placeholder="Choose account"
                  onPress={() => sourceSheetRef.current?.present()}
                />
                <Controller
                  control={payForm.control}
                  name="amount"
                  rules={{
                    validate: (v, values) => {
                      const n = parseFloat(v);
                      if (isNaN(n) || n < 0.01) {
                        return "Enter what you paid";
                      }
                      return (
                        overdraftFor({ accountId: values.fromId, amount: v, fee: values.fee, paymentId: undefined })
                          ?.message ?? true
                      );
                    },
                  }}
                  render={({ field: { value, onChange, onBlur }, fieldState }) => (
                    <>
                      <AppTextInput
                        label="Payment (₱)"
                        isAmount
                        value={value}
                        onChangeText={(text) => {
                          onChange(text);
                          setIsAmountDirty(true);
                        }}
                        onBlur={onBlur}
                        placeholder="0.00"
                        error={overdraftFieldError({
                          fieldError: fieldState.error?.message,
                          overdraftMessage: currentOverdraft?.message,
                          isShown: isAmountDirty || isStatementDirty || fieldState.isTouched || currentOverdraft != null,
                        })}
                        testID="card-bill-payment-input"
                      />
                      <ShortfallCallout
                        fieldError={fieldState.error?.message}
                        overdraft={currentOverdraft}
                        surface="spend"
                        receipt={receipt}
                        onPress={(pressedOverdraft, sourceId) => {
                          const draft = buildDraft(bill);
                          sheetRef.current?.dismiss(() => onTransferIn(draft, pressedOverdraft, sourceId));
                        }}
                      />
                    </>
                  )}
                />
                <Controller
                  control={payForm.control}
                  name="fee"
                  rules={{
                    validate: (v) => {
                      if (v === "") {
                        return true;
                      }
                      const n = parseFloat(v);
                      return (!isNaN(n) && n >= 0) || "Must be ≥ 0";
                    },
                  }}
                  render={({ field: { value, onChange, onBlur }, fieldState }) => (
                    <AppTextInput
                      label="Payment fee (₱)"
                      isAmount
                      value={value}
                      onChangeText={onChange}
                      onBlur={onBlur}
                      placeholder="Optional, charged on top"
                      error={fieldState.isTouched ? fieldState.error?.message : undefined}
                      testID="card-bill-fee-input"
                    />
                  )}
                />
                <Controller
                  control={payForm.control}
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
              </View>
            )}
            <View className="mt-4 gap-2">
              {isPayable ? (
                <>
                  <AppButton
                    label="Pay bill"
                    onPress={onPay}
                    disabled={!isValid || !payForm.formState.isValid}
                    testID="card-bill-pay-button"
                  />
                  <AppButton
                    label="Save amount"
                    variant="tonal"
                    onPress={onSave}
                    disabled={!isValid}
                    loading={isSubmitting}
                    testID="card-bill-save-button"
                  />
                </>
              ) : (
                <AppButton
                  label="Save amount"
                  onPress={onSave}
                  disabled={!isValid}
                  loading={isSubmitting}
                  testID="card-bill-save-button"
                />
              )}
              {footer?.(() => sheetRef.current?.dismiss())}
              {!bill.isEstimate && (
                <AppButton
                  label="Use estimate"
                  variant="ghost"
                  onPress={() => saveAmount(null)}
                  testID="card-bill-use-estimate-button"
                />
              )}
            </View>
          </View>
        ) : null}
      </AppBottomSheet>
      <AccountPickerSheet
        ref={sourceSheetRef}
        options={sources}
        value={fromId}
        onChange={(id) => payForm.setValue("fromId", id, { shouldDirty: true, shouldValidate: true })}
      />
    </>
  );
});
