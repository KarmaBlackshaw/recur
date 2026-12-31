import type { TBalanceChange } from "@/utils/accounts/findOverdraft";
import { signedSpend } from "@/utils/accounts/signedSpend";
import type { AccountType, LoanInput } from "@/types";

export function loanOutChanges(
  loan: Pick<LoanInput, "accountId" | "principal">,
  accountType: AccountType | undefined
): TBalanceChange[] {
  if (loan.accountId == null) {
    return [];
  }
  return [{ accountId: loan.accountId, amount: signedSpend(loan.principal, accountType) }];
}
