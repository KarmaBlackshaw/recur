import type { Account } from "@/types";
import { statementWindow } from "@/utils/accounts/statementWindow";

// The cut-off day of the statement a plan month (year, 0-based month) is billed in; null for a card with no billing days.
export function installmentChargeDate(
  card: Pick<Account, "statementDay" | "dueDay"> | undefined,
  year: number,
  month: number
): Date | null {
  if (card?.statementDay == null || card.dueDay == null) {
    return null;
  }
  return statementWindow(card.statementDay, card.dueDay, year, month).cutoff;
}
