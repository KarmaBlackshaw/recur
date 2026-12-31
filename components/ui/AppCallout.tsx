import React, { ReactNode } from "react";
import { View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { AppButton } from "@/components/ui/AppButton";
import { AppText } from "@/components/ui/AppText";
import { colors } from "@/constants/theme";
import { FeatherIconName } from "@/types";
import { mergeClassNames } from "@/utils/mergeClassNames";

export type TAppCalloutTone = "negative" | "positive";

export type TAppCalloutAction = {
  label: string;
  onPress: () => void;
  testID?: string;
};

export type TAppCalloutProps = {
  tone: TAppCalloutTone;
  icon: FeatherIconName;
  title: ReactNode;
  children?: ReactNode;
  action?: TAppCalloutAction;
  className?: string;
  testID?: string;
};

const TONE: Record<TAppCalloutTone, { panel: string; icon: string }> = {
  negative: { panel: "bg-overdue/[0.08] border border-overdue/[0.22]", icon: colors.overdue },
  positive: { panel: "bg-paid/[0.08] border border-paid/[0.22]", icon: colors.paid },
};

// Plain Views on purpose: NativeWind drops className on a reanimated view on web.
export function AppCallout({ tone, icon, title, children, action, className, testID }: TAppCalloutProps): React.JSX.Element {
  const t = TONE[tone];

  return (
    <View testID={testID} className={mergeClassNames(`rounded-xl p-3 ${t.panel}`, className)}>
      <View className="flex-row items-start gap-2">
        <View className="mt-[2px]">
          <Feather name={icon} size={16} color={t.icon} />
        </View>
        <View className="flex-1">
          <AppText variant="body-bold">{title}</AppText>
          {typeof children === "string" ? (
            <AppText variant="meta" className="mt-0.5">{children}</AppText>
          ) : (
            children
          )}
        </View>
      </View>
      {action ? (
        <AppButton variant="primary" label={action.label} onPress={action.onPress} testID={action.testID} className="mt-2.5" />
      ) : null}
    </View>
  );
}
