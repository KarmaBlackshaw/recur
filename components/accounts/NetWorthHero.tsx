import React from "react";
import { View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { AppText } from "@/components/ui/AppText";
import { AppHeroAmount } from "@/components/ui/AppHeroAmount";
import { AppHeroFooterRow } from "@/components/ui/AppHeroFooterRow";
import { NetWorthParts } from "@/components/netWorth/NetWorthParts";
import { useNetWorth } from "@/utils/useNetWorth";
import { netWorthParts } from "@/utils/netWorth/netWorthParts";
import { signedAmount } from "@/utils/signedAmount";
import { colors } from "@/constants/theme";
import { HIDDEN_AMOUNT } from "@/constants/accounts";

interface NetWorthHeroProps {
  isAmountHidden?: boolean;
  onHistoryPress: () => void;
}

export function NetWorthHero({ isAmountHidden = false, onHistoryPress }: NetWorthHeroProps) {
  const { assets, lent, owed, net } = useNetWorth();
  const isNegative = net < 0;
  const netText = signedAmount(net);
  const displayAmount = (value: number) => (isAmountHidden ? HIDDEN_AMOUNT : signedAmount(value));
  const partsLabel = netWorthParts({ assets, lent, owed })
    .map(({ label, value }) => `${label} ${signedAmount(value)}`)
    .join(", ");

  return (
    <View
      className={`rounded-2xl border ${
        isNegative ? "bg-overdue/[0.06] border-overdue/30" : "bg-surface border-white/[0.07]"
      }`}
      testID="accounts-net-worth"
    >
      <View className="px-4 pt-4 pb-3" accessible accessibilityLabel={`Net worth ${netText}. ${partsLabel}`}>
        <AppText variant="overline">Net worth</AppText>
        <View className="flex-row items-center gap-2 mt-1">
          {isNegative && <Feather name="alert-triangle" size={20} color={colors.overdue} />}
          <AppHeroAmount
            value={displayAmount(net)}
            tone={isNegative ? "negative" : "neutral"}
            className="flex-1"
            testID="accounts-net-worth-value"
          />
        </View>
        <NetWorthParts
          assets={assets}
          lent={lent}
          owed={owed}
          isAmountHidden={isAmountHidden}
          testID="accounts-net-worth"
        />
      </View>
      <AppHeroFooterRow
        icon="trending-up"
        label="Net worth over time"
        className="px-4"
        testID="net-worth-history-row"
        onPress={onHistoryPress}
      />
    </View>
  );
}
