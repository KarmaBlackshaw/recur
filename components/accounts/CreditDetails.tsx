import React from "react";
import { View } from "react-native";
import dayjs from "dayjs";
import { AppDetailRow } from "@/components/ui/AppDetailRow";
import { isBillTbd } from "@/utils/cardBills";
import { nextOccurrence } from "@/utils/dateHelpers";
import { availableCreditFor } from "@/utils/accounts/availableCreditFor";
import { isBillOverdue } from "@/utils/accounts/isBillOverdue";
import { formatAmount } from "@/utils/formatAmount";
import { reminderLabel } from "@/utils/reminders";
import type { Account, CardBill } from "@/types";

function billState(bill: CardBill) {
  if (isBillTbd(bill)) {
    return "TBD";
  }
  if (bill.isPaid && bill.amount > 0) {
    return "Paid";
  }
  return bill.paid > 0 ? `${formatAmount(bill.remaining)} left` : formatAmount(bill.remaining);
}

interface CreditDetailsProps {
  account: Account;
  balance: number;
  // Installment plans' still-unbilled total on this card (getUnbilledHold).
  hold: number;
  dueBill?: CardBill;
  today: Date;
  onDueBillPress: () => void;
  onInstallmentsPress: () => void;
}

export function CreditDetails({ account, balance, hold, dueBill, today, onDueBillPress, onInstallmentsPress }: CreditDetailsProps) {
  const available = availableCreditFor(account.creditLimit, balance, hold);
  const isActive = account.archivedAt == null;
  const dueOn = dueBill?.dueDate ?? (account.dueDay != null ? nextOccurrence(account.dueDay, today) : undefined);
  const dueDate = dueOn ? dayjs(dueOn).format("MMM D") : "";
  const showHold = hold > 0 && account.creditLimit != null;

  return (
    <View className="mx-5 mb-4 rounded-2xl px-4 py-2 bg-surface border border-border">
      {account.creditLimit != null && <AppDetailRow label="Limit" value={formatAmount(account.creditLimit)} />}
      {showHold && (
        <>
          <AppDetailRow
            label={balance < 0 ? "Credit balance" : "Owed now"}
            value={formatAmount(Math.abs(balance))}
            testID="card-details-owed"
          />
          <AppDetailRow
            label="Installments to bill"
            value={formatAmount(hold)}
            tone="accent"
            onPress={onInstallmentsPress}
            testID="installments-to-bill-row"
          />
          <View className="border-t border-border my-1" />
        </>
      )}
      {available != null && (
        <AppDetailRow
          label={available < 0 ? "Over limit by" : "Available"}
          value={formatAmount(Math.abs(available))}
          tone={available < 0 ? "negative" : "neutral"}
          isBold={showHold}
          testID="card-details-available"
        />
      )}
      {account.statementDay != null && isActive && (
        <AppDetailRow label="Next cut-off" value={dayjs(nextOccurrence(account.statementDay, today)).format("MMM D")} />
      )}
      {account.dueDay != null && isActive && (
        // Opens the bill from here too, so one set from Home (even to ₱0, which hides it there) stays editable.
        <AppDetailRow
          label="Payment due"
          value={dueBill ? `${dueDate} · ${billState(dueBill)}` : dueDate}
          tone={dueBill && isBillOverdue(dueBill, today) ? "negative" : undefined}
          onPress={dueBill ? onDueBillPress : undefined}
          testID="card-details-payment-due"
        />
      )}
      {account.statementDay != null && account.dueDay != null && isActive && (
        <AppDetailRow label="Reminder" value={reminderLabel(account.reminderDaysBefore)} />
      )}
    </View>
  );
}
