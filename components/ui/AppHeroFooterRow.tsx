import React from "react";
import { TouchableOpacity } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { AppText } from "@/components/ui/AppText";
import { colors } from "@/constants/theme";
import { mergeClassNames } from "@/utils/mergeClassNames";
import type { FeatherIconName } from "@/types";

interface AppHeroFooterRowProps {
  icon: FeatherIconName;
  label: string;
  onPress: () => void;
  className?: string;
  testID?: string;
}

export function AppHeroFooterRow({ icon, label, onPress, className, testID }: AppHeroFooterRowProps) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      testID={testID}
      className={mergeClassNames("min-h-[44px] flex-row items-center px-5 border-t border-white/[0.07]", className)}
    >
      <Feather name={icon} size={16} color={colors.textSecondary} />
      <AppText variant="body-bold" className="flex-1 ml-3 text-sm text-white">
        {label}
      </AppText>
      <Feather name="chevron-right" size={18} color={colors.textMuted} />
    </TouchableOpacity>
  );
}
