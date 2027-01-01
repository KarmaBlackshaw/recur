import React from "react";
import { TouchableOpacity, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { AppText } from "@/components/ui/AppText";
import { AppLabel } from "@/components/ui/AppLabel";
import { colors } from "@/constants/theme";
import type { FeatherIconName } from "@/types";

interface Props {
  label: string;
  value: string;
  // Shown muted when `value` is empty.
  placeholder?: string;
  icon?: FeatherIconName;
  onPress: () => void;
  caption?: string;
  error?: string | boolean;
  // Read-only: not pressable, a lock glyph replaces the icon, the value is dimmed.
  isLocked?: boolean;
  // Shown under a locked field instead of `caption`.
  lockedCaption?: string;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}

// A form row that opens a picker (sheet, calendar, list). Same frame as AppTextInput.
export function AppSelectField({
  label,
  value,
  placeholder,
  icon = "chevron-right",
  onPress,
  caption,
  error,
  isLocked = false,
  lockedCaption,
  accessibilityLabel,
  accessibilityHint,
}: Props) {
  const isEmpty = value === "";
  const valueTone = isEmpty ? "text-textMuted" : isLocked ? "text-textSecondary" : "text-white";
  const helperText = isLocked && lockedCaption ? lockedCaption : caption;
  return (
    <View>
      <AppLabel>{label}</AppLabel>
      <TouchableOpacity
        className={`bg-surface border rounded-[10px] px-4 py-4 flex-row items-center justify-between gap-3 mb-1 ${error ? "border-overdue" : "border-border"}`}
        onPress={onPress}
        disabled={isLocked}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? `${label}, ${isEmpty ? placeholder ?? "not set" : value}`}
        accessibilityHint={typeof error === "string" ? error : accessibilityHint}
      >
        <AppText
          variant="body-medium"
          className={`shrink text-base ${valueTone}`}
          numberOfLines={1}
        >
          {isEmpty ? placeholder : value}
        </AppText>
        <Feather name={isLocked ? "lock" : icon} size={16} color={colors.textMuted} />
      </TouchableOpacity>
      {typeof error === "string" && error !== "" ? (
        <View className="flex-row items-start gap-1.5 mb-1" accessibilityLiveRegion="polite">
          <View className="mt-[2px]">
            <Feather name="alert-circle" size={12} color={colors.overdue} />
          </View>
          <AppText variant="meta" className="flex-1 text-overdue">{error}</AppText>
        </View>
      ) : helperText ? (
        <AppText variant="caption" className="px-1 mb-2">{helperText}</AppText>
      ) : null}
    </View>
  );
}
