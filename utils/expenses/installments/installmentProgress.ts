import type { Expense } from "@/types";
import {
  installmentSchedule,
  type InstallmentCycle,
  type InstallmentLedger,
} from "@/utils/expenses/installments/installmentSchedule";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";
import { round } from "@/utils/round";

export interface InstallmentProgress {
  billedCount: number;
  totalMonths: number;
  billedAmount: number;
  remainingAmount: number;
  nextUnbilled: InstallmentCycle | null;
  unbilledCount: number; // cycles inside the (possibly capped) end with status !== "paid" AND left > 0
}

export function installmentProgress(expense: Expense, ledger: InstallmentLedger): InstallmentProgress {
  const cycles = installmentSchedule(expense, ledger);
  let billed = 0;
  let remaining = 0;
  for (const { amount, left } of cycles) {
    billed += (amount ?? 0) - (left ?? 0);
    remaining += left ?? 0;
  }
  return {
    billedCount: cycles.filter(({ status }) => status === "paid").length,
    totalMonths: isInstallment(expense) ? expense.installmentMonths : 0,
    billedAmount: round(billed, 2),
    remainingAmount: round(remaining, 2),
    nextUnbilled: cycles.find(({ status }) => status !== "paid") ?? null,
    unbilledCount: cycles.filter(({ status, left }) => status !== "paid" && (left ?? 0) > 0).length,
  };
}
