import { TRANSACTION_KIND_LABEL, type AccountTransaction } from "@/types";
import {
  isBoolean,
  isFiniteNumber,
  isInteger,
  isKeyOf,
  isMonthIndex,
  isOptional,
  isRecord,
  isString,
} from "@/utils/backup/guards";
import type { TAllFields } from "@/utils/backup/types";

export function parseTransaction(value: unknown): AccountTransaction | null {
  if (!isRecord(value)) {
    return null;
  }
  const {
    id,
    accountId,
    kind,
    amount,
    expenseId,
    cycleYear,
    cycleMonth,
    transferId,
    note,
    category,
    loanId,
    reversesId,
    repaymentId,
    isStatementAware,
    createdAt,
  } = value;
  if (
    !isString(id) ||
    !isString(accountId) ||
    !isString(createdAt) ||
    !isKeyOf(TRANSACTION_KIND_LABEL, kind) ||
    !isFiniteNumber(amount)
  ) {
    return null;
  }
  if (
    !isOptional(expenseId, isString) ||
    !isOptional(transferId, isString) ||
    !isOptional(note, isString) ||
    !isOptional(category, isString) ||
    !isOptional(loanId, isString) ||
    !isOptional(reversesId, isString) ||
    !isOptional(repaymentId, isString) ||
    !isOptional(isStatementAware, isBoolean) ||
    !isOptional(cycleYear, isInteger) ||
    !isOptional(cycleMonth, isMonthIndex)
  ) {
    return null;
  }
  if ((kind === "reversal") !== isString(reversesId)) {
    return null;
  }
  const row: TAllFields<AccountTransaction> = {
    id,
    accountId,
    kind,
    amount,
    expenseId: expenseId ?? null,
    cycleYear: cycleYear ?? null,
    cycleMonth: cycleMonth ?? null,
    transferId: transferId ?? null,
    note: note ?? null,
    category: category ?? null,
    loanId: loanId ?? null,
    reversesId: reversesId ?? null,
    repaymentId: repaymentId ?? null,
    isStatementAware: Boolean(isStatementAware),
    createdAt,
  };
  return row;
}
