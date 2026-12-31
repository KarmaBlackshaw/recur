import type { TNetWorthPoint } from "@/types";
import { pointTitle } from "@/utils/netWorth/netWorthLabels";
import { roundMoney } from "@/utils/netWorth/roundMoney";

export interface TNetWorthRow {
  key: string;
  index: number;
  title: string;
  meta?: "Today";
  net: number;
  delta: number | null;
}

export function netWorthRows(points: readonly TNetWorthPoint[], window: readonly TNetWorthPoint[]): TNetWorthRow[] {
  const offset = points.length - window.length;
  const rows: TNetWorthRow[] = [];
  for (let i = window.length - 1; i >= 0; i--) {
    const point = window[i];
    const prevIndex = offset + i - 1;
    const prev = prevIndex >= 0 ? points[prevIndex] : undefined;
    const row: TNetWorthRow = {
      key: point.key,
      index: i,
      title: pointTitle(point),
      net: point.net,
      delta: prev ? roundMoney(point.net - prev.net) : null,
    };
    if (point.isToday) {
      row.meta = "Today";
    }
    rows.push(row);
  }
  return rows;
}
