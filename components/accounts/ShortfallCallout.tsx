import React, { useEffect, useRef } from "react";
import { View, type ViewInstance } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { AppCallout } from "@/components/ui/AppCallout";
import { AppText } from "@/components/ui/AppText";
import { useFormReveal } from "@/components/ui/AppFormScrollView";
import { colors } from "@/constants/theme";
import { useAccounts } from "@/context/AccountContext";
import type { OverdraftError } from "@/utils/accounts/OverdraftError";
import { shortfallCalloutState } from "@/utils/accounts/shortfallCalloutState";
import {
  shortfallBalanceLine,
  shortfallTitle,
  shortfallWayOut,
  transferInLabel,
  transferInReceiptText,
  type TShortfallSurface,
} from "@/utils/accounts/shortfallCopy";
import { shortfallSource } from "@/utils/accounts/shortfallSource";
import { sourceBalances } from "@/utils/accounts/sourceBalances";
import { transferInSource } from "@/utils/accounts/transferInSource";
import type { TTransferInDone } from "@/utils/accounts/transferInRequest";
import { mergeClassNames } from "@/utils/mergeClassNames";

export type TShortfallCalloutProps = {
  fieldError: string | undefined;
  overdraft: OverdraftError | undefined;
  surface: TShortfallSurface;
  onPress: (overdraft: OverdraftError, sourceId: string) => void;
  receipt?: TTransferInDone | null;
  transferForm?: { fromId?: string; toId?: string; isTransferIn: boolean };
  className?: string;
};

// The input above already adds mb-1; on the confirm sheet a hero card sits above instead.
const CALLOUT_MARGIN: Record<TShortfallSurface, string> = {
  transfer: "mt-2 mb-2",
  spend: "mt-2 mb-2",
  receive: "mt-2 mb-2",
  confirm: "mt-3",
};

const RECEIPT_MARGIN: Record<TShortfallSurface, string> = {
  transfer: "mt-1 mb-1",
  spend: "mt-1 mb-1",
  receive: "mt-1 mb-1",
  confirm: "mt-3",
};

// Overdraft on the field: a coral callout, with an action button when another account covers the shortfall.
// No overdraft but a finished top-up: a mint receipt line in the same slot.
export function ShortfallCallout({
  fieldError,
  overdraft,
  surface,
  onPress,
  receipt,
  transferForm,
  className,
}: TShortfallCalloutProps): React.JSX.Element | null {
  const { activeAccounts, getBalance, nameOf } = useAccounts();
  const { reveal } = useFormReveal();
  const wrapperRef = useRef<ViewInstance>(null);
  const release = useRef<(() => void) | null>(null);

  const sources = sourceBalances(activeAccounts, getBalance);
  const isFieldOverdraft = overdraft != null && fieldError === overdraft.message;
  const sourceId =
    overdraft == null
      ? undefined
      : transferForm
        ? transferInSource({
            overdraftAccountId: overdraft.account.id,
            shortfall: overdraft.shortfall,
            fromId: transferForm.fromId ?? "",
            toId: transferForm.toId ?? "",
            isTransferIn: transferForm.isTransferIn,
            sources,
          })
        : shortfallSource({ overdraftAccountId: overdraft.account.id, shortfall: overdraft.shortfall, sources });
  const state = shortfallCalloutState({
    isFieldOverdraft,
    sourceId,
    isArchived: overdraft?.account.archivedAt != null,
    hasReceipt: receipt != null,
  });
  const isCallout = state === "covered" || state === "deadEnd";

  // Leaving the callout states drops the keyboard pin.
  useEffect(() => {
    if (!isCallout) {
      release.current?.();
      release.current = null;
    }
  }, [isCallout]);

  useEffect(
    () => () => {
      release.current?.();
      release.current = null;
    },
    []
  );

  // Pin from layout, so a measure never runs before the callout is laid out.
  const handleLayout = () => {
    if (!isCallout) {
      return;
    }
    release.current?.();
    release.current = reveal(wrapperRef.current);
  };

  if (state === "receipt" && receipt != null) {
    return (
      <View
        testID="transfer-in-receipt"
        className={mergeClassNames("flex-row items-start gap-1.5", className ?? RECEIPT_MARGIN[surface])}
      >
        <View className="mt-[2px]">
          <Feather name="check-circle" size={12} color={colors.paid} />
        </View>
        <AppText variant="meta" className="text-paid flex-1">
          {transferInReceiptText({
            amount: receipt.amount,
            fromName: nameOf(receipt.fromAccountId),
            toName: nameOf(receipt.toAccountId),
            toBalance: getBalance(receipt.toAccountId),
          })}
        </AppText>
      </View>
    );
  }

  if (!isCallout || overdraft == null) {
    return null;
  }

  const name = nameOf(overdraft.account.id);
  const { lead, amount, tail } = shortfallTitle(name, overdraft.shortfall);
  const copyInput = {
    name,
    available: overdraft.available,
    shortfall: overdraft.shortfall,
    current: getBalance(overdraft.account.id),
  };
  const action =
    state === "covered" && sourceId
      ? {
          label: transferInLabel(overdraft.shortfall, nameOf(sourceId)),
          onPress: () => onPress(overdraft, sourceId),
          testID: "transfer-in-button",
        }
      : undefined;

  return (
    <View ref={wrapperRef} onLayout={handleLayout}>
      <AppCallout
        tone="negative"
        icon="alert-circle"
        testID="shortfall-callout"
        className={className ?? CALLOUT_MARGIN[surface]}
        title={
          <>
            <AppText variant="body-bold">{lead}</AppText>
            <AppText variant="body-bold" className="text-overdue">
              {amount}
            </AppText>
            <AppText variant="body-bold">{tail}</AppText>
          </>
        }
        action={action}
      >
        {state === "covered" ? shortfallBalanceLine(copyInput) : shortfallWayOut({ surface, ...copyInput })}
      </AppCallout>
    </View>
  );
}
