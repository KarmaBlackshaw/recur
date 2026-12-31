import type { Expense, InstallmentPlan } from "@/types";
import type { MonthLedger } from "@/utils/expenses/displayAmountOf";
import { installmentAmounts } from "@/utils/expenses/installments/installmentAmounts";
import { installmentCycles, type InstallmentMonth } from "@/utils/expenses/installments/installmentCycles";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";
import { isFrozenMonth } from "@/utils/expenses/isFrozenMonth";
import { monthKey } from "@/utils/monthKey";
import { round } from "@/utils/round";

export interface InstallmentSplitCycle extends InstallmentMonth {
  amount: number;
  isFrozen: boolean;
}

// Each cycle's amount. A frozen cycle (paid or part paid) keeps its stored amount, or its baseline share when none was
// stored. The cycles still to bill split what the frozen ones left of the total; the first of them absorbs the centavos.
// Reads raw monthAmounts, never displayAmountOf, which calls back into this.
export function installmentSplit(plan: InstallmentPlan & Pick<Expense, "id">, ledger: MonthLedger): InstallmentSplitCycle[] {
  if (!isInstallment(plan)) {
    return [];
  }
  const baseline = installmentAmounts(plan.installmentTotal, plan.installmentMonths);
  const cycles = installmentCycles(plan).map((cycle) => {
    const isFrozen = isFrozenMonth(plan.id, cycle.year, cycle.month, ledger);
    const stored = ledger.monthAmounts[monthKey(plan.id, cycle.year, cycle.month)] ?? null;
    return { ...cycle, isFrozen, frozenAmount: stored ?? baseline[cycle.index] ?? 0 };
  });
  const frozenTotal = round(
    cycles.reduce((sum, { isFrozen, frozenAmount }) => (isFrozen ? sum + frozenAmount : sum), 0),
    2
  );
  const unfrozenCount = cycles.filter(({ isFrozen }) => !isFrozen).length;
  const shares = installmentAmounts(round(Math.max(0, plan.installmentTotal - frozenTotal), 2), unfrozenCount);
  let unfrozenIndex = 0;
  return cycles.map(({ frozenAmount, ...cycle }) => ({
    ...cycle,
    amount: cycle.isFrozen ? frozenAmount : (shares[unfrozenIndex++] ?? 0),
  }));
}
