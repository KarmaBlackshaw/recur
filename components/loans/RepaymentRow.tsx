import React from "react";
import { AppListRow } from "@/components/ui/AppListRow";
import { useAccounts } from "@/context/AccountContext";
import { SwipeableRow } from "@/components/ui/SwipeableRow";
import { formatAmount } from "@/utils/formatAmount";
import { formatFullDate } from "@/utils/dates/formatFullDate";
import { repaymentLabels } from "@/utils/loans/repaymentLabels";
import type { TRepayment } from "@/types";

interface Props {
  repayment: TRepayment;
  onRevert: () => void;
}

export function RepaymentRow({ repayment, onRevert }: Props) {
  const { nameOf } = useAccounts();
  const labels = repaymentLabels(repayment, nameOf);
  const title = `Paid into ${labels.account}`;
  const meta = [labels.loans, labels.extra ?? labels.settled].filter(Boolean).join(" · ");
  const amount = `+${formatAmount(repayment.total)}`;
  const caption = formatFullDate(repayment.paidAt);

  return (
    <SwipeableRow rightAction={{ label: "Revert", icon: "rotate-ccw", tone: "negative", onPress: onRevert }}>
      <AppListRow
        icon="arrow-down-left"
        iconTone="positive"
        title={title}
        meta={meta}
        amount={amount}
        amountTone="positive"
        caption={caption}
        accessibilityLabel={`${title}, ${amount}, ${meta}, ${caption}`}
      />
    </SwipeableRow>
  );
}
