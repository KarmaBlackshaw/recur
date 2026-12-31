import { installmentAmounts } from "@/utils/expenses/installments/installmentAmounts";
import { round } from "@/utils/round";

export type InstallmentDriver = "total" | "monthly";

function isAmount(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value > 0;
}

// Links the form's Total and Monthly fields: the driver (the last-typed field) is returned unchanged and the other
// one is derived from it. Mid-plan, `alreadyCharged` and `frozenCount` leave the billed cycles out of the split, so the
// derived Monthly is the share of the remaining cycles (the last one, since the first absorbs the remainder).
// The derived value is null while the inputs can't produce one.
export function linkInstallmentAmounts(a: {
  driver: InstallmentDriver;
  total: number | null;
  monthly: number | null;
  months: number | null;
  alreadyCharged?: number;
  frozenCount?: number;
}): { total: number | null; monthly: number | null } {
  const { driver, total, monthly, months, alreadyCharged = 0, frozenCount = 0 } = a;
  const remainingMonths = months === null || !Number.isInteger(months) ? 0 : months - frozenCount;

  if (driver === "total") {
    if (!isAmount(total) || remainingMonths <= 0) {
      return { total, monthly: null };
    }
    const shares = installmentAmounts(round(total - alreadyCharged, 2), remainingMonths);
    return { total, monthly: shares.length > 0 ? shares[shares.length - 1] : null };
  }

  if (!isAmount(monthly) || remainingMonths <= 0) {
    return { total: null, monthly };
  }
  return { total: round(alreadyCharged + monthly * remainingMonths, 2), monthly };
}
