import { canChangeLoan } from "@/utils/loans/canChangeLoan";
import { round } from "@/utils/round";
import { toCents } from "@/utils/splits/toCents";
import type { TLoanPayment, TLoanTerms } from "@/types";

// Smallest principal canChangeLoan accepts for a loan with repayments, moved to `lentAt`.
// The search bound is principal + Σ payments, not the principal: a later lentAt can drop
// interest anniversaries, so the true floor can sit above today's principal.
export function minLoanShare({
  loan,
  payments,
  lentAt,
  today,
}: {
  loan: TLoanTerms;
  payments: TLoanPayment[];
  lentAt: string;
  today: string;
}): number {
  if (payments.length === 0) {
    return 0.01;
  }
  const paidTotal = payments.reduce((sum, payment) => sum + payment.amount, 0);
  const upper = Math.max(1, toCents(round(loan.principal + paidTotal, 2)));
  const isAccepted = (cents: number) =>
    canChangeLoan({
      current: { loan, payments },
      next: { loan: { ...loan, principal: cents / 100, lentAt }, payments },
      today,
    });

  let low = 1;
  let high = upper;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (isAccepted(middle)) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  return low / 100;
}
