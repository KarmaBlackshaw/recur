import React from "react";
import { View } from "react-native";
import { AppText } from "@/components/ui/AppText";
import { netWorthParts } from "@/utils/netWorth/netWorthParts";
import { signedAmount } from "@/utils/signedAmount";
import { HIDDEN_AMOUNT } from "@/constants/accounts";
import type { NetWorth } from "@/types";

interface NetWorthPartsProps extends Pick<NetWorth, "assets" | "lent" | "owed"> {
  isAmountHidden: boolean;
  testID: string;
}

export function NetWorthParts({ assets, lent, owed, isAmountHidden, testID }: NetWorthPartsProps): React.JSX.Element {
  return (
    <View className="flex-row gap-3 mt-3 pt-3 border-t border-white/[0.07]">
      {netWorthParts({ assets, lent, owed }).map(({ key, label, value }) => (
        <View key={key} className="flex-1">
          <AppText variant="meta">{label}</AppText>
          <AppText
            variant="amount-sm"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
            testID={`${testID}-${key}`}
          >
            {isAmountHidden ? HIDDEN_AMOUNT : signedAmount(value)}
          </AppText>
        </View>
      ))}
    </View>
  );
}
