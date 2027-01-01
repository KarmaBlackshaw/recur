import type { Account, Expense } from "@/types";
import { isBillCard } from "@/utils/accounts/isBillCard";
import { billForPurchase } from "@/utils/cardBills";
import type { ActiveInstallmentPlan } from "@/utils/expenses/installments/activeInstallmentPlans";
import { installmentChargeDate } from "@/utils/expenses/installments/installmentChargeDate";
import type { InstallmentCycle } from "@/utils/expenses/installments/installmentSchedule";

export interface UpcomingInstallment {
  expense: Expense;
  cycle: InstallmentCycle;
  chargeDate: Date | null;
}

// Keyed by the statement band's `${year}-${month}` key: the band whose due month is the plan's next unbilled cycle
// (a plan month's due day is the card's due day).
// With `today`, only the current open statement's band gets rows: a plan whose next unbilled cycle is an earlier
// skipped month, or one that starts after the open statement, produces none. Without `today` every plan gets its row.
export function upcomingInstallmentRows(
  plans: ActiveInstallmentPlan[],
  card: Account,
  today?: Date
): Record<string, UpcomingInstallment[]> {
  let openKey: string | undefined;
  if (today !== undefined) {
    if (!isBillCard(card)) {
      return {};
    }
    const { dueDate } = billForPurchase(card.statementDay, card.dueDay, today);
    openKey = `${dueDate.getFullYear()}-${dueDate.getMonth()}`;
  }
  const rows: Record<string, UpcomingInstallment[]> = {};
  for (const { expense, progress } of plans) {
    const cycle = progress.nextUnbilled;
    if (cycle === null) {
      continue;
    }
    const key = `${cycle.year}-${cycle.month}`;
    if (openKey !== undefined && key !== openKey) {
      continue;
    }
    rows[key] = [...(rows[key] ?? []), { expense, cycle, chargeDate: installmentChargeDate(card, cycle.year, cycle.month) }];
  }
  return rows;
}
