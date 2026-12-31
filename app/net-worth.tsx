import React, { useState } from "react";
import { TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import Feather from "@expo/vector-icons/Feather";
import { EmptyState } from "@/components/EmptyState";
import { HideAmountsToggle } from "@/components/accounts/HideAmountsToggle";
import { NetWorthHistoryList } from "@/components/netWorth/NetWorthHistoryList";
import { NetWorthPointHero } from "@/components/netWorth/NetWorthPointHero";
import { AppTabs } from "@/components/ui/AppTabs";
import { AppText } from "@/components/ui/AppText";
import { LoadingState } from "@/components/ui/LoadingState";
import { DEFAULT_NET_WORTH_RANGE, NET_WORTH_RANGES, parseAmountsHidden } from "@/constants/netWorth";
import { colors } from "@/constants/theme";
import type { TNetWorthRange } from "@/types";
import { historyEmptyMessage } from "@/utils/netWorth/netWorthLabels";
import { useHiddenAmounts } from "@/utils/useHiddenAmounts";
import { useNetWorthHistory } from "@/utils/useNetWorthHistory";

interface NetWorthHeaderProps {
  isAmountHidden: boolean;
  onToggleAmountHidden: () => void;
}

function NetWorthHeader({ isAmountHidden, onToggleAmountHidden }: NetWorthHeaderProps): React.JSX.Element {
  return (
    <View className="flex-row items-center pl-3 pr-2 pt-2 pb-1">
      <TouchableOpacity
        onPress={() => router.back()}
        className="w-11 h-11 items-center justify-center"
        testID="net-worth-back"
      >
        <Feather name="chevron-left" size={24} color={colors.secondary} />
      </TouchableOpacity>
      <AppText variant="title" className="flex-1" numberOfLines={1}>
        Net worth
      </AppText>
      <HideAmountsToggle isHidden={isAmountHidden} onToggle={onToggleAmountHidden} testID="net-worth-eye-toggle" />
    </View>
  );
}

export default function NetWorthScreen(): React.JSX.Element {
  const params = useLocalSearchParams<{ hidden?: string }>();
  const [range, setRange] = useState<TNetWorthRange>(DEFAULT_NET_WORTH_RANGE);
  const [isAmountHidden, { toggle: toggleAmountHidden }] = useHiddenAmounts(
    "net-worth",
    parseAmountsHidden(params.hidden)
  );
  const { points, isLoading } = useNetWorthHistory();

  if (isLoading || points.length === 0) {
    return (
      <SafeAreaView className="flex-1 bg-background">
        <NetWorthHeader isAmountHidden={isAmountHidden} onToggleAmountHidden={toggleAmountHidden} />
        <LoadingState />
      </SafeAreaView>
    );
  }

  if (points.length < 2) {
    return (
      <SafeAreaView className="flex-1 bg-background">
        <NetWorthHeader isAmountHidden={isAmountHidden} onToggleAmountHidden={toggleAmountHidden} />
        <View className="pt-3">
          <NetWorthPointHero
            overline="Net worth today"
            point={points[0]}
            change={null}
            isAmountHidden={isAmountHidden}
          />
        </View>
        <EmptyState icon="trending-up" title="One month so far" message={historyEmptyMessage(points[0])} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-background">
      <NetWorthHeader isAmountHidden={isAmountHidden} onToggleAmountHidden={toggleAmountHidden} />
      <AppTabs tabs={NET_WORTH_RANGES} value={range} onChange={setRange} className="mx-5 mt-1" />
      <NetWorthHistoryList points={points} range={range} isAmountHidden={isAmountHidden} />
    </SafeAreaView>
  );
}
