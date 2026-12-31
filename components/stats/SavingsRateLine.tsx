import React from "react";
import { View } from "react-native";
import { AppText } from "@/components/ui/AppText";
import { formatSavingsRate } from "@/utils/stats/savingsRate";

export function savingsRateClassName(percent: number): string {
  if (percent > 0) {
    return "text-paid";
  }
  if (percent < 0) {
    return "text-secondary";
  }
  return "text-white";
}

export function SavingsRateLine({ percent }: { percent: number }) {
  return (
    <View className="flex-row items-baseline justify-center gap-2 pt-3">
      <AppText variant="meta" className="text-sm">
        Savings rate
      </AppText>
      <AppText variant="amount" className={savingsRateClassName(percent)} testID="stats-savings-rate">
        {formatSavingsRate(percent)}
      </AppText>
    </View>
  );
}
