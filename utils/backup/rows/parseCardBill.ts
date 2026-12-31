import type { CardBillOverride } from "@/types";
import { isFiniteNumber, isInteger, isMonthIndex, isRecord, isString } from "@/utils/backup/guards";
import type { TAllFields } from "@/utils/backup/types";

export function parseCardBill(value: unknown): CardBillOverride | null {
  if (!isRecord(value)) {
    return null;
  }
  const { accountId, year, month, amount } = value;
  if (!isString(accountId) || !isInteger(year) || !isMonthIndex(month) || !isFiniteNumber(amount)) {
    return null;
  }
  const row: TAllFields<CardBillOverride> = { accountId, year, month, amount };
  return row;
}
