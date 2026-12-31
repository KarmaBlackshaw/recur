import { useMemo } from "react";
import { useAccounts } from "@/context/AccountContext";
import { summarizePeriodActivity } from "@/utils/activity/summarizePeriodActivity";
import { isInPeriod } from "@/utils/dateHelpers";
import type { ActivityFeed } from "@/utils/useActivityFeed";
import type { Period } from "@/types";

export function usePeriodActivity(feed: ActivityFeed, year: number, month: number, period: Period) {
  const { transactions } = useAccounts();

  return useMemo(
    () => summarizePeriodActivity(feed, transactions, ({ effDate }) => isInPeriod(effDate, year, month, period)),
    [feed, transactions, year, month, period]
  );
}
