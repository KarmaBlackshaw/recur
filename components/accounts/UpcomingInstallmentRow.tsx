import React from "react";
import { View } from "react-native";
import { AppListRow } from "@/components/ui/AppListRow";
import { formatAmount } from "@/utils/formatAmount";

interface Props {
  title: string;
  meta: string;
  amount: number;
  onPress: () => void;
  testID?: string;
}

// A card installment not yet charged: muted, tappable, no swipe action.
export function UpcomingInstallmentRow({ title, meta, amount, onPress, testID }: Props) {
  const formatted = formatAmount(amount);

  return (
    <View testID={testID}>
      <AppListRow
        icon="layers"
        isMuted
        title={title}
        meta={meta}
        amount={formatted}
        caption="Not charged yet"
        onPress={onPress}
        accessibilityLabel={`${title}, ${meta}, ${formatted}, not charged yet`}
      />
    </View>
  );
}
