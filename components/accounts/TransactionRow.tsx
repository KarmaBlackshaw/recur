import React from "react";
import type { AccessibilityActionEvent } from "react-native";
import dayjs from "dayjs";
import { AppListRow } from "@/components/ui/AppListRow";
import { SwipeableRow, type SwipeAction } from "@/components/ui/SwipeableRow";
import { useLoans } from "@/context/LoanContext";
import { categoryIcon } from "@/utils/categories";
import { formatAmount } from "@/utils/formatAmount";
import {
  TRANSACTION_KIND_LABEL,
  type AccountTransaction,
  type AccountType,
  type FeatherIconName,
  type TransactionKind,
} from "@/types";

const KIND_ICON: Record<TransactionKind, FeatherIconName> = {
  payment: "shopping-bag",
  interest: "trending-up",
  tax: "percent",
  transfer: "repeat",
  fee: "scissors",
  adjust: "sliders",
  income: "arrow-down-left",
  loan_out: "arrow-up-right",
  loan_in: "arrow-down-left",
  reversal: "rotate-ccw",
};

interface Props {
  transaction: AccountTransaction;
  accountType: AccountType;
  isBillPayment?: boolean;
  reversal?: AccountTransaction;
  original?: AccountTransaction;
  onPress?: () => void;
  rightAction?: SwipeAction;
  statementMode?: boolean;
  statementLabel?: { title: string; meta?: string };
}

function titleOf(transaction: AccountTransaction, borrower: string | undefined, isBillPayment: boolean) {
  if (borrower != null && transaction.kind === "loan_out") {
    return `Lent to ${borrower}`;
  }
  if (borrower != null && transaction.kind === "loan_in") {
    return `${borrower} repaid`;
  }
  if (borrower != null && transaction.kind === "income") {
    return `${TRANSACTION_KIND_LABEL.income} from ${borrower}`;
  }
  if (isBillPayment && transaction.kind === "transfer") {
    return "Bill payment";
  }
  if (isBillPayment && transaction.kind === "fee") {
    return "Bill payment fee";
  }
  return TRANSACTION_KIND_LABEL[transaction.kind];
}

function reversalTitleOf(
  original: AccountTransaction | undefined,
  borrowerOf: (loanId: string | null) => string | undefined,
  isBillPayment: boolean
) {
  if (!original) {
    return TRANSACTION_KIND_LABEL.reversal;
  }
  return `Reversal: ${titleOf(original, borrowerOf(original.loanId), isBillPayment)}`;
}

export function TransactionRow({
  transaction,
  accountType,
  isBillPayment = false,
  reversal,
  original,
  onPress,
  rightAction,
  statementMode = false,
  statementLabel,
}: Props) {
  const { borrowerOf } = useLoans();
  const isReversal = transaction.kind === "reversal";
  const isReverted = reversal != null;
  const isInert = isReversal || isReverted;
  const label = statementMode ? statementLabel : undefined;
  const defaultTitle = isReversal
    ? reversalTitleOf(original, borrowerOf, isBillPayment)
    : titleOf(transaction, borrowerOf(transaction.loanId), isBillPayment);
  const title = label?.title ?? defaultTitle;
  const source = isReversal ? original : transaction;
  const icon = isReversal
    ? categoryIcon(null, KIND_ICON.reversal)
    : categoryIcon(transaction.category, KIND_ICON[transaction.kind]);
  const isMoneyIn = accountType === "credit" ? transaction.amount < 0 : transaction.amount > 0;
  const signed = `${transaction.amount < 0 ? "−" : "+"}${formatAmount(Math.abs(transaction.amount))}`;
  const time = dayjs(transaction.createdAt).format(label ? "MMM D" : "h:mm A");
  const defaultMeta = [source?.category, source?.note].filter(Boolean).join(" · ") || undefined;
  const meta = label ? label.meta : defaultMeta;
  const caption = reversal != null ? `Reverted ${dayjs(reversal.createdAt).format("MMM D")}` : time;
  const details = label
    ? [label.meta, caption].filter(Boolean).join(", ")
    : [source?.category, source?.note, caption].filter(Boolean).join(", ");
  const rowAction = isInert ? undefined : rightAction;
  const rowPress = isInert ? undefined : onPress;

  function handleAccessibilityAction({ nativeEvent }: AccessibilityActionEvent) {
    if (nativeEvent.actionName === "rightAction") {
      rowAction?.onPress();
    }
  }

  const row = (
    <AppListRow
      icon={icon}
      iconTone={isMoneyIn ? "positive" : "neutral"}
      title={title}
      meta={meta}
      amount={signed}
      amountTone={isMoneyIn ? "positive" : "neutral"}
      caption={caption}
      isMuted={isReverted}
      onPress={rowPress}
      accessibilityLabel={`${title}, ${signed}, ${details}`}
      accessibilityHint={rowPress ? "Opens details" : undefined}
      accessibilityActions={rowAction ? [{ name: "rightAction", label: rowAction.label }] : undefined}
      onAccessibilityAction={rowAction ? handleAccessibilityAction : undefined}
    />
  );

  if (!rowAction) {
    return row;
  }
  return <SwipeableRow rightAction={rowAction}>{row}</SwipeableRow>;
}
