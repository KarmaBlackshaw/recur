import type { Account } from "@/types";

export function isBillCard<T extends Pick<Account, "type" | "statementDay" | "dueDay">>(
  account: T
): account is T & { statementDay: number; dueDay: number } {
  return account.type === "credit" && account.statementDay != null && account.dueDay != null;
}
