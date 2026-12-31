import type { TBalanceChange } from "@/utils/accounts/findOverdraft";
import { parseOptionalAmount } from "@/utils/accounts/parseOptionalAmount";
import type { AccountTransaction } from "@/types";

export interface TPayBalanceCheck {
  changes: TBalanceChange[];
  isReplaced?: (transaction: AccountTransaction) => boolean;
}

export interface TPayBalanceChangesInput {
  accountId: string;
  amount: string;
  paymentId: string | undefined;
  fee?: string;
}

export function payBalanceChanges({ accountId, amount, paymentId, fee }: TPayBalanceChangesInput): TPayBalanceCheck | undefined {
  const parsedAmount = parseFloat(amount);
  if (isNaN(parsedAmount) || parsedAmount <= 0) {
    return undefined;
  }
  const parsedFee = parseOptionalAmount(fee ?? "") || 0;
  const changes = [{ accountId, amount: -(parsedAmount + parsedFee) }];
  if (paymentId == null) {
    return { changes };
  }
  return { changes, isReplaced: (transaction) => transaction.id === paymentId };
}
