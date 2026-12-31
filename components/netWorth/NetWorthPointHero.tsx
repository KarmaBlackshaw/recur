import React from "react";
import { AppHeroCard } from "@/components/ui/AppHeroCard";
import { AppText } from "@/components/ui/AppText";
import { NetWorthParts } from "@/components/netWorth/NetWorthParts";
import { signedAmount } from "@/utils/signedAmount";
import { HIDDEN_AMOUNT } from "@/constants/accounts";
import type { NetWorth } from "@/types";
import type { TNetWorthChange } from "@/utils/netWorth/netWorthLabels";

interface NetWorthPointHeroProps {
  overline: string;
  point: NetWorth;
  change: TNetWorthChange | null;
  isAmountHidden: boolean;
}

function changeClassName(delta: number): string {
  if (delta > 0) {
    return "text-paid";
  }
  if (delta < 0) {
    return "text-secondary";
  }
  return "text-textSecondary";
}

export function NetWorthPointHero({
  overline,
  point,
  change,
  isAmountHidden,
}: NetWorthPointHeroProps): React.JSX.Element {
  return (
    <AppHeroCard
      overline={overline}
      value={isAmountHidden ? HIDDEN_AMOUNT : signedAmount(point.net)}
      tone="neutral"
      isNegative={point.net < 0}
      className="mx-5"
      testID="net-worth-hero"
      valueTestID="net-worth-value"
    >
      {change != null && !isAmountHidden && (
        <AppText variant="meta" className={`mt-1 ${changeClassName(change.delta)}`} testID="net-worth-change">
          {change.text}
        </AppText>
      )}
      <NetWorthParts
        assets={point.assets}
        lent={point.lent}
        owed={point.owed}
        isAmountHidden={isAmountHidden}
        testID="net-worth"
      />
    </AppHeroCard>
  );
}
