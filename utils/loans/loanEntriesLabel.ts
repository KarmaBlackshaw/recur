import { countsLabel } from "@/utils/countLabel";

export function loanEntriesLabel({ paymentCount, incomeCount }: { paymentCount: number; incomeCount: number }) {
  return countsLabel([
    { count: paymentCount, singular: "payment", plural: "payments" },
    { count: incomeCount, singular: "income entry", plural: "income entries" },
  ]);
}
