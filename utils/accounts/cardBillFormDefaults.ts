import type { CardBill } from "@/types";
import { cardBillPaymentText } from "@/utils/accounts/cardBillPaymentText";
import { isBillTbd } from "@/utils/cardBills";

export interface CardBillPaymentValues {
  amount: string;
  paidAt: string;
  fromId: string;
  fee: string;
  note: string;
}

export interface CardBillDraftValues {
  statement: string;
  isStatementDirty: boolean;
  payment: CardBillPaymentValues;
  isAmountDirty: boolean;
}

export function cardBillFormDefaults(a: { statement: CardBill; defaultFromId: string; now: Date }): CardBillDraftValues {
  const { statement, defaultFromId, now } = a;
  return {
    statement: isBillTbd(statement) ? "" : statement.amount.toFixed(2),
    isStatementDirty: false,
    payment: {
      amount: cardBillPaymentText(statement.remaining),
      paidAt: now.toISOString(),
      fromId: defaultFromId,
      fee: "",
      note: "",
    },
    isAmountDirty: false,
  };
}
