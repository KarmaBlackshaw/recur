import { useEffect } from "react";
import { useAccounts } from "@/context/AccountContext";
import { payBalanceChanges, type TPayBalanceChangesInput } from "@/utils/accounts/payBalanceChanges";
import type { OverdraftError } from "@/utils/accounts/OverdraftError";

export function usePaymentOverdraft({
  isOpen,
  resetKey,
  accountId,
  fee,
  getAmount,
  revalidate,
}: {
  isOpen: boolean;
  resetKey: unknown;
  accountId: string;
  fee?: string;
  getAmount: () => string;
  revalidate: () => void;
}): (input: TPayBalanceChangesInput) => OverdraftError | undefined {
  const { overdraftError, transactions } = useAccounts();

  useEffect(() => {
    if (isOpen && getAmount() !== "") {
      revalidate();
    }
  }, [isOpen, resetKey, accountId, fee, transactions]);

  return (input) => {
    const check = payBalanceChanges(input);
    return check && overdraftError(check.changes, check.isReplaced);
  };
}
