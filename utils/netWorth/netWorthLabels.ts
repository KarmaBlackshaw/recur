import dayjs from "dayjs";
import type { TNetWorthPoint } from "@/types";
import { roundMoney } from "@/utils/netWorth/roundMoney";
import { signedNet } from "@/utils/stats/netReadout";

export interface TNetWorthChange {
  delta: number;
  text: string;
}

function monthOf(key: string): dayjs.Dayjs {
  return dayjs(`${key}-01`);
}

export function pointOverline(point: Pick<TNetWorthPoint, "key" | "isToday">): string {
  if (point.isToday) {
    return "Net worth today";
  }
  return `Net worth · end of ${monthOf(point.key).format("MMM YYYY")}`;
}

export function pointTitle(point: Pick<TNetWorthPoint, "key">): string {
  return monthOf(point.key).format("MMMM YYYY");
}

export function netWorthChange(window: readonly TNetWorthPoint[], index: number): TNetWorthChange | null {
  if (index <= 0 || window.length < 2) {
    return null;
  }
  const selected = window[index];
  if (!selected) {
    return null;
  }
  const first = window[0];
  const last = window[window.length - 1];
  const delta = roundMoney(selected.net - first.net);
  const isSameYear = first.key.slice(0, 4) === last.key.slice(0, 4);
  const since = monthOf(first.key).endOf("month").format(isSameYear ? "MMM D" : "MMM D, YYYY");
  return { delta, text: `${signedNet(delta)} since ${since}` };
}

export function historyEmptyMessage(today: Pick<TNetWorthPoint, "key">): string {
  const month = monthOf(today.key);
  return `Recur has records from ${month.format("MMMM YYYY")} only. The line starts when ${month.format("MMMM")} ends.`;
}
