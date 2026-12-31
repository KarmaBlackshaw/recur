import type { TNetWorthRange, TOption } from "@/types";

export const NET_WORTH_RANGE_MONTHS: Record<TNetWorthRange, number | null> = { "6m": 6, "12m": 12, all: null };

export const NET_WORTH_RANGES: TOption<TNetWorthRange>[] = [
  { label: "6 months", value: "6m" },
  { label: "12 months", value: "12m" },
  { label: "All", value: "all" },
];

export const DEFAULT_NET_WORTH_RANGE: TNetWorthRange = "6m";

// Anything but "false" means hidden (a deep link without the param keeps the privacy default).
export function parseAmountsHidden(value: string | undefined): boolean {
  return value !== "false";
}
