import type { Account, Expense } from "@/types";
import { payFromAccountId } from "@/utils/accounts/payFromAccountId";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";

// The card an installment plan charges: its own credit account while that one is active. Undefined for any other bill,
// or once the card is archived or deleted.
export function installmentCard(expense: Expense, activeAccounts: Account[]): Account | undefined {
  if (!isInstallment(expense)) {
    return undefined;
  }
  return activeAccounts.find(({ id, type }) => id === expense.accountId && type === "credit");
}

// The account a plan month is charged to: the plan's own card while it is active, whatever was requested; otherwise
// the requested account, or where the bill normally pays from.
export function installmentPayAccountId(expense: Expense, requested: string | undefined, activeAccounts: Account[]): string {
  return installmentCard(expense, activeAccounts)?.id ?? requested ?? payFromAccountId(expense, activeAccounts);
}
