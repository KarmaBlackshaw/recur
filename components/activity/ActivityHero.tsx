import React from "react";
import { AppText } from "@/components/ui/AppText";
import { AppHeroCard, type HeroTone } from "@/components/ui/AppHeroCard";
import { AppHeroFooterRow } from "@/components/ui/AppHeroFooterRow";
import { signedAmount } from "@/utils/signedAmount";

interface ActivityHeroProps {
  overline: string;
  total: number;
  tone: HeroTone;
  caption?: string;
  onStatsPress: () => void;
}

export function ActivityHero({ overline, total, tone, caption, onStatsPress }: ActivityHeroProps) {
  return (
    <AppHeroCard
      overline={overline}
      value={signedAmount(total)}
      tone={tone}
      isNegative={total < 0}
      footer={<AppHeroFooterRow icon="pie-chart" label="Stats" onPress={onStatsPress} />}
      className="mx-5 mt-3 mb-1"
    >
      {caption != null && (
        <AppText variant="meta" className="mt-1" testID="activity-hero-caption">
          {caption}
        </AppText>
      )}
    </AppHeroCard>
  );
}
