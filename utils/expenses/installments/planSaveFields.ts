import type { Expense, ExpenseFormValues } from "@/types";

type ExpenseFields = Omit<Expense, "id" | "createdAt">;

// What an Installment-mode save adds on top of the form's common fields. The plan's keys go out explicitly and the db
// works out the end from the first bill and the months. A plan with nothing left to split (paid off early, ended,
// billed in full) sends no plan keys: undefined keeps the stored plan. Its start stays the stored month, since the db
// reads an undefined start as none.
export function planSaveFields(a: {
  values: Pick<ExpenseFormValues, "installmentTotal" | "installmentMonthly" | "installmentMonths">;
  lockedPlan: Expense | null;
  dueDay: number;
}): Partial<ExpenseFields> {
  const { values, lockedPlan, dueDay } = a;
  if (lockedPlan) {
    return {
      amount: undefined,
      installmentTotal: undefined,
      installmentMonths: undefined,
      startYear: lockedPlan.startYear,
      startMonth: lockedPlan.startMonth,
      endYear: undefined,
      endMonth: undefined,
    };
  }
  return {
    isVariable: false,
    amount: parseFloat(values.installmentMonthly),
    installmentTotal: parseFloat(values.installmentTotal),
    installmentMonths: Number(values.installmentMonths),
    endYear: null,
    endMonth: null,
    recurrence: "monthly",
    dueDay,
    reminderDaysBefore: null,
  };
}
