import React from "react";
import { View, TouchableOpacity } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { AppText } from "@/components/ui/AppText";
import { colors } from "@/constants/theme";
import { formatAmount } from "@/utils/formatAmount";
import type { FeatherIconName } from "@/types";

interface Props {
  label: string;
  icon: FeatherIconName;
  accent: string;
  total?: number;
  count?: number;
  caption?: string;
  isCollapsed?: boolean;
  onToggle?: () => void;
  subtitle?: string;
  subtitleTone?: SubtitleTone;
  rightCaption?: string;
  onPress?: () => void;
  testID?: string;
}

type SubtitleTone = "neutral" | "positive" | "negative";

const SUBTITLE_TONE_CLASS: Record<SubtitleTone, string> = {
  neutral: "",
  positive: "text-paid",
  negative: "text-overdue",
};

export function BandHeader({
  label,
  icon,
  accent,
  total,
  count,
  caption,
  isCollapsed = false,
  onToggle,
  subtitle,
  subtitleTone = "neutral",
  rightCaption,
  onPress,
  testID,
}: Props) {
  const heading = count != null ? `${label} · ${count}` : label;
  const title = caption ? `${heading}, ${caption}` : heading;
  const accessibilityLabel = total != null ? `${title}, ${formatAmount(total)}` : title;
  const chevron = (
    <Feather name={isCollapsed ? "chevron-down" : "chevron-up"} size={16} color={colors.textMuted} />
  );
  const hasSecondLine = Boolean(subtitle || rightCaption);
  const secondLine = hasSecondLine ? (
    <View className="mt-0.5 flex-row items-center justify-between gap-2 pl-6">
      {subtitle ? (
        <AppText variant="meta" className={SUBTITLE_TONE_CLASS[subtitleTone]}>
          {subtitle}
        </AppText>
      ) : (
        <View />
      )}
      {rightCaption ? <AppText variant="caption">{rightCaption}</AppText> : null}
    </View>
  ) : null;
  const content = (
    <>
      <View className="flex-row items-center gap-2">
        <Feather name={icon} size={14} color={accent} />
        <AppText variant="overline" style={{ color: accent }}>
          {heading}
        </AppText>
        {caption ? <AppText variant="meta">{caption}</AppText> : null}
      </View>
      <View className="flex-row items-center gap-2">
        {total != null ? <AppText variant="amount-sm">{formatAmount(total)}</AppText> : null}
        {onToggle && !onPress ? chevron : null}
      </View>
    </>
  );

  if (onPress) {
    return (
      <View className="px-5 pt-6 pb-2">
        <View className="flex-row items-center justify-between">
          <TouchableOpacity
            className="flex-1 flex-row items-center justify-between"
            activeOpacity={0.7}
            onPress={onPress}
            testID={testID}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel}
          >
            {content}
          </TouchableOpacity>
          {onToggle ? (
            <TouchableOpacity
              className="-my-3 ml-2 min-h-[44px] min-w-[16px] items-end justify-center"
              activeOpacity={0.7}
              hitSlop={{ left: 12, right: 12 }}
              onPress={onToggle}
              testID={testID ? `${testID}-toggle` : undefined}
              accessibilityRole="button"
              accessibilityState={{ expanded: !isCollapsed }}
              accessibilityHint={isCollapsed ? "Expands the section" : "Collapses the section"}
            >
              {chevron}
            </TouchableOpacity>
          ) : null}
        </View>
        {secondLine ? (
          <TouchableOpacity activeOpacity={0.7} onPress={onPress}>
            {secondLine}
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  if (hasSecondLine) {
    const body = (
      <>
        <View className="flex-row items-center justify-between">{content}</View>
        {secondLine}
      </>
    );
    if (onToggle) {
      return (
        <TouchableOpacity
          className="px-5 pt-6 pb-2"
          activeOpacity={0.7}
          onPress={onToggle}
          testID={testID}
          accessibilityRole="button"
          accessibilityState={{ expanded: !isCollapsed }}
          accessibilityLabel={accessibilityLabel}
          accessibilityHint={isCollapsed ? "Expands the section" : "Collapses the section"}
        >
          {body}
        </TouchableOpacity>
      );
    }
    return (
      <View
        accessible
        className="px-5 pt-6 pb-2"
        testID={testID}
        accessibilityRole="header"
        accessibilityLabel={accessibilityLabel}
      >
        {body}
      </View>
    );
  }

  if (onToggle) {
    return (
      <TouchableOpacity
        className="flex-row items-center justify-between px-5 pt-6 pb-2"
        activeOpacity={0.7}
        onPress={onToggle}
        testID={testID}
        accessibilityRole="button"
        accessibilityState={{ expanded: !isCollapsed }}
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={isCollapsed ? "Expands the section" : "Collapses the section"}
      >
        {content}
      </TouchableOpacity>
    );
  }

  return (
    <View
      accessible
      className="flex-row items-center justify-between px-5 pt-6 pb-2"
      testID={testID}
      accessibilityRole="header"
      accessibilityLabel={accessibilityLabel}
    >
      {content}
    </View>
  );
}
