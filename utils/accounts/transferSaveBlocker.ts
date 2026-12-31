import { validateOptionalAmount } from "@/utils/accounts/validateOptionalAmount";
import { validateTransferAmount } from "@/utils/accounts/validateTransferAmount";

export interface TTransferSaveBlockerInput {
  archivedAccountName: string | undefined;
  sourceCount: number;
  destinationCount: number;
  fromId: string;
  toId: string;
  amount: string;
  fee: string;
  income: string;
  canEarnIncome: boolean;
  overdraftAccountName: string | undefined;
}

export function transferSaveBlocker(input: TTransferSaveBlockerInput): string | undefined {
  const {
    archivedAccountName,
    sourceCount,
    destinationCount,
    fromId,
    toId,
    amount,
    fee,
    income,
    canEarnIncome,
    overdraftAccountName,
  } = input;

  if (archivedAccountName) {
    return `${archivedAccountName} is archived. Unarchive it or choose another account to save.`;
  }
  if (sourceCount === 0) {
    return "Add a debit or cash account to save";
  }
  if (destinationCount === 0) {
    return "Add another account to save";
  }
  if (fromId === "") {
    return "Pick a From account to save";
  }
  if (toId === "") {
    return "Pick a To account to save";
  }
  if (toId === fromId) {
    return "Pick a different To account to save";
  }
  if (amount.trim() === "") {
    return "Enter an amount to save";
  }
  if (validateTransferAmount(amount) !== true) {
    return "Enter at least ₱0.01 to save";
  }
  if (overdraftAccountName) {
    return `Not enough in ${overdraftAccountName} to save`;
  }
  if (validateOptionalAmount(fee) !== true) {
    return "Fix the transfer fee to save";
  }
  if (canEarnIncome && validateOptionalAmount(income) !== true) {
    return "Fix the amount earned to save";
  }
  return undefined;
}
