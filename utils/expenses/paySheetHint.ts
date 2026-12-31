import { canPayPart, type BillProgress } from "@/utils/expenses/billProgress";
import { formatAmount } from "@/utils/formatAmount";
import { round } from "@/utils/round";

export function paySheetHint({
  amount,
  progress,
  isEditingPayment,
  hasOverdraft,
  accountBalance,
}: {
  amount: number;
  progress: BillProgress | null;
  isEditingPayment: boolean;
  hasOverdraft: boolean;
  accountBalance: number;
}): string | undefined {
  if (progress) {
    if (isNaN(amount) || amount < 0) {
      return "Enter an amount to mark it paid";
    }
    if (hasOverdraft) {
      const balance = round(accountBalance, 2);
      const maxPart =
        progress.left == null ? balance : Math.min(balance, round(progress.left - 0.01, 2));
      if (maxPart > 0) {
        return `Enter ${formatAmount(maxPart)} or less to pay part now`;
      }
      return undefined;
    }
    if (progress.left != null && amount > 0 && !canPayPart(progress, amount)) {
      return "That covers the bill. Lower it to pay part.";
    }
    return undefined;
  }
  if (isNaN(amount) || (isEditingPayment ? amount <= 0 : amount < 0)) {
    return "Enter an amount to save";
  }
  return undefined;
}
