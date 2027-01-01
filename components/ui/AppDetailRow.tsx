import React from "react";
import { TouchableOpacity, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { AppText } from "@/components/ui/AppText";
import { AMOUNT_TONE, type RowTone } from "@/components/ui/AppListRow";
import { colors } from "@/constants/theme";

interface AppDetailRowProps {
  label: string;
  value: string;
  tone?: RowTone;
  onPress?: () => void;
  testID?: string;
  // Emphasises the value (e.g. an "Available" or "Total" line).
  isBold?: boolean;
}

// items-baseline puts the small label on the value's text baseline. The value wrapper below keeps
// items-center for the chevron, and Yoga takes a View's baseline from its first child (the value text).
const ROW_CLASS = "flex-row items-baseline justify-between gap-4 py-1.5";

export function AppDetailRow({ label, value, tone = "neutral", onPress, testID, isBold = false }: AppDetailRowProps) {
  const content = (
    <>
      <AppText variant="meta">{label}</AppText>
      <View className="shrink flex-row items-center gap-1">
        <AppText variant={isBold ? "body-bold" : "body-medium"} className={`shrink text-right ${AMOUNT_TONE[tone]}`}>{value}</AppText>
        {onPress && <Feather name="chevron-right" size={16} color={colors.textMuted} />}
      </View>
    </>
  );

  if (!onPress) {
    return <View testID={testID} className={ROW_CLASS}>{content}</View>;
  }

  return (
    <TouchableOpacity
      testID={testID}
      className={ROW_CLASS}
      onPress={onPress}
      activeOpacity={0.7}
      hitSlop={{ top: 6, bottom: 6 }}
    >
      {content}
    </TouchableOpacity>
  );
}
