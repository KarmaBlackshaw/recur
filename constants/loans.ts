import type { TLoanSort, TOption } from "@/types";

export const EXISTING_LOAN = "Existing loan";

export const OTHER_PAYMENT_INCOME = "income from another payment";

export const LOAN_SORTS: TOption<TLoanSort>[] = [
  { label: "Newest lent", value: "newest" },
  { label: "Oldest lent", value: "oldest" },
  { label: "Active first", value: "activeFirst" },
  { label: "Settled first", value: "settledFirst" },
];
