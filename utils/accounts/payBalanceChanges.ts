import type { TBalanceChange } from "@/utils/accounts/findOverdraft";
import type { AccountTransaction } from "@/types";

export interface TPayBalanceCheck {
  changes: TBalanceChange[];
  isReplaced?: (transaction: AccountTransaction) => boolean;
}

interface TPayBalanceChangesInput {
  accountId: string;
  amount: string;
  paymentId: string | undefined;
}

export function payBalanceChanges({ accountId, amount, paymentId }: TPayBalanceChangesInput): TPayBalanceCheck | undefined {
  const parsedAmount = parseFloat(amount);
  if (isNaN(parsedAmount) || parsedAmount <= 0) {
    return undefined;
  }
  const changes = [{ accountId, amount: -parsedAmount }];
  if (paymentId == null) {
    return { changes };
  }
  return { changes, isReplaced: (transaction) => transaction.id === paymentId };
}
