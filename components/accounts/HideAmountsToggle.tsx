import React from "react";
import { TouchableOpacity } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { colors } from "@/constants/theme";

interface HideAmountsToggleProps {
  isHidden: boolean;
  onToggle: () => void;
  testID?: string;
}

export function headerToggleClass(isOn: boolean): string {
  return isOn
    ? "size-11 items-center justify-center rounded-full bg-primary/20"
    : "size-11 items-center justify-center rounded-full";
}

export function HideAmountsToggle({ isHidden, onToggle, testID }: HideAmountsToggleProps) {
  return (
    <TouchableOpacity
      onPress={onToggle}
      activeOpacity={0.7}
      className={headerToggleClass(!isHidden)}
      testID={testID}
    >
      <Feather
        name={isHidden ? "eye-off" : "eye"}
        size={22}
        color={isHidden ? colors.text : colors.secondary}
      />
    </TouchableOpacity>
  );
}
