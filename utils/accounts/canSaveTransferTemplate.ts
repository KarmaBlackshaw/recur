import type { Account } from "@/types";

export function canSaveTransferTemplate(activeAccounts: readonly Pick<Account, "type">[]): boolean {
  return activeAccounts.length >= 2 && activeAccounts.some((a) => a.type !== "credit");
}
