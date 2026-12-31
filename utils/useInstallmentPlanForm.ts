import { useMemo } from "react";
import dayjs from "dayjs";
import type { UseFormReturn } from "react-hook-form";
import { useAccounts } from "@/context/AccountContext";
import { useExpenses } from "@/context/ExpenseContext";
import type { Account, Expense, ExpenseFormValues } from "@/types";
import { installmentChargeDate } from "@/utils/expenses/installments/installmentChargeDate";
import { installmentEndMonth } from "@/utils/expenses/installments/installmentEndMonth";
import { installmentPreview } from "@/utils/expenses/installments/installmentPreview";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";
import { linkInstallmentAmounts, type InstallmentDriver } from "@/utils/expenses/installments/linkInstallmentAmounts";
import { isPlanMonths } from "@/utils/expenses/installments/planMonthBounds";
import { planSaveFields } from "@/utils/expenses/installments/planSaveFields";
import { validateInstallmentEdit } from "@/utils/expenses/installments/validateInstallmentEdit";
import { isFrozenMonth } from "@/utils/expenses/isFrozenMonth";
import { useMemoizedFn } from "@/utils/useMemoizedFn";
import { useUpdateEffect } from "@/utils/useUpdateEffect";

type PlanFormMethods = Pick<
  UseFormReturn<ExpenseFormValues>,
  "watch" | "getValues" | "setValue" | "resetField" | "formState"
>;

function finiteOrNull(value: number): number | null {
  return Number.isFinite(value) ? value : null;
}

function billedCaption(count: number): string {
  return `Locked: ${count} ${count === 1 ? "month" : "months"} already billed`;
}

// The Add/Edit expense form's Installment mode: the plan's checks, locks, captions and preview, the Total / Monthly
// link and what a save sends.
export function useInstallmentPlanForm(a: {
  form: PlanFormMethods;
  editingExpense: Expense | null;
  payCard: Account | undefined;
  isInstallmentMode: boolean;
}) {
  const { form, editingExpense, payCard, isInstallmentMode } = a;
  const { watch, getValues, setValue, resetField } = form;
  const { isDirty } = form.formState;
  const { paidCycles, installmentLedger, getInstallmentProgress, isPlanPaidOffEarly } = useExpenses();
  const { transactions } = useAccounts();

  const totalWatched = watch("installmentTotal");
  const monthlyWatched = watch("installmentMonthly");
  const monthsWatched = watch("installmentMonths");
  const driver = watch("installmentDriver");
  const startDateWatched = watch("startDate");
  const planTotal = parseFloat(totalWatched);
  const planMonths = Number(monthsWatched);
  const isPlanMonthsValid = isPlanMonths(planMonths);
  const editingPlan = editingExpense && isInstallment(editingExpense) ? editingExpense : null;
  const planProgress = editingPlan ? getInstallmentProgress(editingPlan) : null;
  const isPaidOff = editingPlan != null && isPlanPaidOffEarly(editingPlan);
  // Paid off early, ended or billed in full: nothing is left to split, so Total and Months can't change.
  const isTotalMonthsLocked = planProgress != null && planProgress.unbilledCount === 0;
  // A new plan (null) has nothing billed; its bound is ₱0.01 a month.
  const planCheck =
    editingPlan || isInstallmentMode
      ? validateInstallmentEdit(editingPlan, installmentLedger, { total: planTotal, months: planMonths })
      : null;
  const frozenCount = planCheck?.frozenCount ?? 0;
  // Mid-plan = a paid or part-paid month (frozen), never only a billed one.
  const isMidPlan = editingPlan != null && frozenCount > 0;
  const billedLockCaption = billedCaption(frozenCount);
  const planLockCaption = isPaidOff
    ? "Locked: paid off early. Revert the payoff to edit."
    : "Locked: no months left to split";
  const isModeLocked = isMidPlan || isTotalMonthsLocked;
  const modeLockCaption = isMidPlan ? billedLockCaption : isTotalMonthsLocked ? planLockCaption : undefined;
  const derivedCaption = isTotalMonthsLocked
    ? planLockCaption
    : driver === "total" ? "From the total" : "From the monthly amount";

  const firstBill = dayjs(startDateWatched);
  const chargeDate = isInstallmentMode ? installmentChargeDate(payCard, firstBill.year(), firstBill.month()) : null;
  const lastBill = isPlanMonthsValid ? installmentEndMonth(firstBill.year(), firstBill.month(), planMonths) : null;
  const firstBillCaption =
    chargeDate && lastBill
      ? `Charged ${dayjs(chargeDate).format("MMM D")} · last bill ${dayjs(
          new Date(lastBill.endYear, lastBill.endMonth, 1)
        ).format("MMM YYYY")}`
      : undefined;
  // The hold this plan already puts on the selected card is its own unbilled remainder, so the credit line shows only
  // this plan's change, whatever other plans share the card. A new plan, or one moved to another card, holds nothing
  // there yet.
  const currentHold =
    editingPlan && payCard && editingPlan.accountId === payCard.id ? planProgress?.remainingAmount ?? 0 : 0;
  const preview =
    isInstallmentMode && payCard
      ? installmentPreview({
          plan: editingPlan,
          ledger: installmentLedger,
          total: planTotal,
          months: planMonths,
          startYear: firstBill.year(),
          startMonth: firstBill.month(),
          currentHold,
        })
      : null;
  // The month-count bound mid-plan ("At least N months"); the 2 to 60 range shows under the Other input.
  const monthsFieldError = isPlanMonthsValid ? planCheck?.monthsError : undefined;

  // An existing bill becomes an installment only while none of its months is paid or part paid.
  const canOfferInstallment = useMemo(() => {
    if (!editingExpense || isInstallment(editingExpense)) {
      return true;
    }
    const expenseId = editingExpense.id;
    const paymentCycles = transactions.flatMap((t) =>
      t.kind === "payment" && t.expenseId === expenseId && t.cycleYear != null && t.cycleMonth != null
        ? [{ year: t.cycleYear, month: t.cycleMonth }]
        : []
    );
    const cycles = [...paidCycles.filter((c) => c.expenseId === expenseId), ...paymentCycles];
    return !cycles.some((c) => isFrozenMonth(expenseId, c.year, c.month, installmentLedger));
  }, [editingExpense, transactions, paidCycles, installmentLedger]);

  // Total and Monthly are linked: the last-typed one (the driver) sets the other. Mid-plan the billed months stay out
  // of the split. A plan with nothing left to split keeps its stored amounts.
  function relinkAmounts(next: InstallmentDriver) {
    if (isTotalMonthsLocked) {
      resetField("installmentTotal");
      resetField("installmentMonthly");
      resetField("installmentDriver");
      return;
    }
    setValue("installmentDriver", next);
    const values = getValues();
    const months = Number(values.installmentMonths);
    const linked = linkInstallmentAmounts({
      driver: next,
      total: finiteOrNull(parseFloat(values.installmentTotal)),
      monthly: finiteOrNull(parseFloat(values.installmentMonthly)),
      months: Number.isInteger(months) ? months : null,
      alreadyCharged: planCheck?.alreadyCharged,
      frozenCount: planCheck?.frozenCount,
    });
    const derived = next === "total" ? linked.monthly : linked.total;
    setValue(next === "total" ? "installmentMonthly" : "installmentTotal", derived != null ? derived.toFixed(2) : "", {
      shouldValidate: true,
    });
  }

  // A new month count re-splits from the current driver. Loading a bill into an untouched form keeps its amounts.
  useUpdateEffect(() => {
    if (!isInstallmentMode || !isDirty) {
      return;
    }
    relinkAmounts(getValues("installmentDriver"));
  }, [monthsWatched]);

  // The plan-wide check (total against the months, months against the billed ones) keeps Save disabled while it
  // fails. A plan with nothing left to split isn't checked: its Total and Months can't change.
  const planError = useMemoizedFn((values: ExpenseFormValues): string | undefined => {
    if (isTotalMonthsLocked) {
      return undefined;
    }
    const check = validateInstallmentEdit(editingPlan, installmentLedger, {
      total: parseFloat(values.installmentTotal),
      months: Number(values.installmentMonths),
    });
    return check.monthsError ?? check.totalError;
  });

  // What keeps Save disabled in Installment mode, in the order the fields appear.
  function saveBlocker(): string {
    if (!isTotalMonthsLocked && !(parseFloat(totalWatched) > 0) && !(parseFloat(monthlyWatched) > 0)) {
      return "Enter the total to save";
    }
    if (!isTotalMonthsLocked && !isPlanMonthsValid) {
      return "Pick the number of months to save";
    }
    return "Fill in the required fields to save";
  }

  function saveFields(values: ExpenseFormValues) {
    return planSaveFields({
      values,
      lockedPlan: editingPlan && isTotalMonthsLocked ? editingPlan : null,
      dueDay: payCard?.dueDay ?? 1,
    });
  }

  return {
    driver,
    planCheck,
    isMidPlan,
    isTotalMonthsLocked,
    isModeLocked,
    modeLockCaption,
    planLockCaption,
    billedLockCaption,
    derivedCaption,
    firstBillCaption,
    preview,
    monthsFieldError,
    canOfferInstallment,
    relinkAmounts,
    planError,
    saveBlocker,
    saveFields,
  };
}
