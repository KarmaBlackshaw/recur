import type { Account, CardBill } from "@/types";
import { cardBillFormDefaults, type CardBillDraftValues } from "@/utils/accounts/cardBillFormDefaults";
import { cardBillOwed } from "@/utils/accounts/cardBillOwed";
import { cardBillPaymentText } from "@/utils/accounts/cardBillPaymentText";
import { isBillCard } from "@/utils/accounts/isBillCard";
import { validateStatementAmount } from "@/utils/accounts/validateStatementAmount";

export function restoreCardBillDraft(a: {
  draft: CardBillDraftValues;
  account: Account | undefined;
  statement: CardBill | undefined;
  sourceIds: string[];
  defaultFromId: string;
  now: Date;
}): CardBillDraftValues | undefined {
  const { draft, account, statement, sourceIds, defaultFromId, now } = a;
  if (!account || account.archivedAt != null || !isBillCard(account) || !statement || statement.isPaid) {
    return undefined;
  }
  const defaults = cardBillFormDefaults({ statement, defaultFromId, now });
  let effectiveStatement: number | null = statement.amount;
  if (draft.isStatementDirty) {
    effectiveStatement = validateStatementAmount(draft.statement) === true ? parseFloat(draft.statement) : null;
  }
  return {
    statement: draft.isStatementDirty ? draft.statement : defaults.statement,
    isStatementDirty: draft.isStatementDirty,
    payment: {
      amount: draft.isAmountDirty
        ? draft.payment.amount
        : cardBillPaymentText(cardBillOwed(effectiveStatement, statement)),
      paidAt: draft.payment.paidAt,
      fromId: sourceIds.includes(draft.payment.fromId) ? draft.payment.fromId : defaultFromId,
      fee: draft.payment.fee,
      note: draft.payment.note,
    },
    isAmountDirty: draft.isAmountDirty,
  };
}
