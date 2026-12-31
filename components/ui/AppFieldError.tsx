import React from "react";
import { View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { AppText } from "@/components/ui/AppText";
import { colors } from "@/constants/theme";

interface AppFieldErrorProps {
  message: string;
}

// The inline error row under a form field: alert glyph + overdue meta text.
export function AppFieldError({ message }: AppFieldErrorProps) {
  return (
    <View className="flex-row items-center gap-1.5 mb-1" accessibilityLiveRegion="polite">
      <Feather name="alert-circle" size={12} color={colors.overdue} />
      <AppText variant="meta" className="text-overdue">
        {message}
      </AppText>
    </View>
  );
}
