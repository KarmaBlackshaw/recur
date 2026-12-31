import type { TNetWorthPoint, TNetWorthRange } from "@/types";
import { NET_WORTH_RANGE_MONTHS } from "@/constants/netWorth";

export function windowPoints(points: readonly TNetWorthPoint[], range: TNetWorthRange): TNetWorthPoint[] {
  const months = NET_WORTH_RANGE_MONTHS[range];
  return months == null ? [...points] : points.slice(-months);
}
