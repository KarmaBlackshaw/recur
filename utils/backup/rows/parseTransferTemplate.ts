import type { TransferTemplate } from "@/types";
import { isFiniteNumber, isOptional, isRecord, isString } from "@/utils/backup/guards";
import type { TAllFields } from "@/utils/backup/types";

export function parseTransferTemplate(value: unknown): TransferTemplate | null {
  if (!isRecord(value)) {
    return null;
  }
  const { id, name, fromId, toId, createdAt, amount, fee, income, incomeAccountId, note } = value;
  if (
    !isString(id) ||
    !isString(name) ||
    !isString(fromId) ||
    !isString(toId) ||
    !isString(createdAt) ||
    !isFiniteNumber(amount) ||
    !isFiniteNumber(fee) ||
    !isFiniteNumber(income)
  ) {
    return null;
  }
  if (!isOptional(incomeAccountId, isString) || !isOptional(note, isString)) {
    return null;
  }
  const row: TAllFields<TransferTemplate> = {
    id,
    name,
    fromId,
    toId,
    amount,
    fee,
    income,
    incomeAccountId: incomeAccountId ?? null,
    note: note ?? null,
    createdAt,
  };
  return row;
}
