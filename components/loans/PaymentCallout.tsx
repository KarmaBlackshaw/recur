import React from "react";
import { View } from "react-native";
import Animated, { FadeIn, FadeOut, useReducedMotion } from "react-native-reanimated";
import Feather from "@expo/vector-icons/Feather";
import { AppText } from "@/components/ui/AppText";
import { colors } from "@/constants/theme";
import type { FeatherIconName } from "@/types";

type TTone = "positive" | "negative" | "accent";

const TONES: Record<TTone, { box: string; title: string; icon: FeatherIconName; color: string }> = {
  positive: { box: "border-paid/20 bg-paid/10", title: "text-paid", icon: "plus-circle", color: colors.paid },
  negative: {
    box: "border-overdue/20 bg-overdue/10",
    title: "text-overdue",
    icon: "minus-circle",
    color: colors.overdue,
  },
  accent: {
    box: "border-primary/20 bg-primary/10",
    title: "text-secondary",
    icon: "arrow-right-circle",
    color: colors.secondary,
  },
};

interface Props {
  tone: TTone;
  title: string;
  subtitle: string;
  testID?: string;
}

// A tinted note under a form field: what saving will do to a repayment's Overpayment income.
export function PaymentCallout({ tone, title, subtitle, testID }: Props) {
  const isReducedMotion = useReducedMotion();
  const { box, title: titleClass, icon, color } = TONES[tone];

  return (
    <Animated.View
      entering={isReducedMotion ? undefined : FadeIn.duration(150)}
      exiting={isReducedMotion ? undefined : FadeOut.duration(150)}
      testID={testID}
    >
      {/* NativeWind drops className on a reanimated view on web, so the look lives on a plain inner View. */}
      <View className={`flex-row items-center gap-3 rounded-xl border ${box} px-4 py-3 mt-1 mb-1`}>
        <Feather name={icon} size={18} color={color} />
        <View className="flex-1">
          <AppText variant="body-bold" className={titleClass} testID={testID ? `${testID}-title` : undefined}>
            {title}
          </AppText>
          <AppText variant="meta">{subtitle}</AppText>
        </View>
      </View>
    </Animated.View>
  );
}
