import type { Expense, ExpenseFormValues } from "@/types";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";

export type InstallmentFormFields = Pick<
  ExpenseFormValues,
  "installmentTotal" | "installmentMonthly" | "installmentMonths" | "installmentMonthsChoice" | "installmentDriver"
>;

// A new plan starts on 12 months with no amounts.
const BLANK_INSTALLMENT_FIELDS = {
  installmentTotal: "",
  installmentMonthly: "",
  installmentMonths: "12",
  installmentMonthsChoice: "12",
  installmentDriver: "total",
} satisfies InstallmentFormFields;

function monthsChoiceOf(months: number): ExpenseFormValues["installmentMonthsChoice"] {
  const value = months.toString();
  return value === "3" || value === "6" || value === "12" || value === "24" ? value : "other";
}

// The edit form's installment fields: an installment bill loads its total, months and monthly amount (the stored
// `amount`); any other bill starts blank.
export function installmentFormFields(expense: Expense | null): InstallmentFormFields {
  if (!expense || !isInstallment(expense)) {
    return BLANK_INSTALLMENT_FIELDS;
  }
  return {
    installmentTotal: expense.installmentTotal.toString(),
    installmentMonthly: expense.amount != null ? expense.amount.toFixed(2) : "",
    installmentMonths: expense.installmentMonths.toString(),
    installmentMonthsChoice: monthsChoiceOf(expense.installmentMonths),
    installmentDriver: "total",
  };
}
