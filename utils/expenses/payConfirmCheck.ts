import { payBalanceChanges, type TPayBalanceCheck } from "@/utils/accounts/payBalanceChanges";
import { payFromAccountId } from "@/utils/accounts/payFromAccountId";
import type { BillProgress } from "@/utils/expenses/billProgress";
import type { Account, Expense } from "@/types";

interface TPayConfirmCheckInput {
  expense: Expense;
  progress: BillProgress;
  activeAccounts: Account[];
}

export interface TPayConfirmCheck {
  amount: number;
  accountId: string;
  balance: TPayBalanceCheck | undefined;
}

export function payConfirmCheck({ expense, progress, activeAccounts }: TPayConfirmCheckInput): TPayConfirmCheck {
  const { bill, paid, left } = progress;
  const amount = paid > 0 && left != null ? left : (bill ?? 0);
  const accountId = payFromAccountId(expense, activeAccounts);
  const balance = payBalanceChanges({ accountId, amount: amount.toFixed(2), paymentId: undefined });
  return { amount, accountId, balance };
}
