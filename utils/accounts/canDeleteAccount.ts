import { CASH_ACCOUNT_ID } from "@/constants/accounts";

// Cash is where untracked money lives, so it always stays (it can't be archived either).
export function canDeleteAccount(accountId: string): boolean {
  return accountId !== CASH_ACCOUNT_ID;
}
