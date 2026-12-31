import React from "react";
import { ColorValue, Platform, Switch, SwitchProps } from "react-native";
import { colors } from "@/constants/theme";

// react-native-web's Switch reads `activeThumbColor` (falls back to green #009688 when ON); React Native's typings omit it.
declare module "react-native" {
  interface SwitchProps {
    activeThumbColor?: ColorValue;
  }
}

const WEB_ONLY_PROPS: SwitchProps = Platform.OS === "web" ? { activeThumbColor: colors.text } : {};

export function AppSwitch(props: SwitchProps) {
  return (
    <Switch
      {...props}
      trackColor={{ false: "rgba(255,255,255,0.15)", true: colors.primary }}
      thumbColor={colors.text}
      {...WEB_ONLY_PROPS}
    />
  );
}
