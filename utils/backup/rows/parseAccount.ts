import { isIoniconName } from "@/constants/ionicons";
import { ACCOUNT_TYPE_LABEL, INTEREST_PERIOD_UNIT } from "@/types";
import {
  isDayOfMonth,
  isFiniteNumber,
  isInteger,
  isKeyOf,
  isOptional,
  isRecord,
  isString,
} from "@/utils/backup/guards";
import type { BackupAccount, TAllFields } from "@/utils/backup/types";

export function parseAccount(value: unknown): BackupAccount | null {
  if (!isRecord(value)) {
    return null;
  }
  const {
    id,
    name,
    type,
    sortOrder,
    interestRate,
    interestPeriod,
    taxRate,
    interestAccruedThrough,
    creditLimit,
    statementDay,
    dueDay,
    reminderDaysBefore,
    color,
    icon,
    logoUri,
    bank,
    archivedAt,
    createdAt,
  } = value;
  if (!isString(id) || !isString(name) || !isString(createdAt) || !isKeyOf(ACCOUNT_TYPE_LABEL, type)) {
    return null;
  }
  if (
    !isOptional(sortOrder, isInteger) ||
    !isOptional(interestRate, isFiniteNumber) ||
    !isOptional(taxRate, isFiniteNumber) ||
    !isOptional(creditLimit, isFiniteNumber) ||
    !isOptional(statementDay, isDayOfMonth) ||
    !isOptional(dueDay, isDayOfMonth) ||
    !isOptional(reminderDaysBefore, isInteger) ||
    !isOptional(interestAccruedThrough, isString) ||
    !isOptional(color, isString) ||
    !isOptional(icon, isString) ||
    !isOptional(logoUri, isString) ||
    !isOptional(bank, isString) ||
    !isOptional(archivedAt, isString)
  ) {
    return null;
  }
  if (interestPeriod !== undefined && interestPeriod !== null && !isKeyOf(INTEREST_PERIOD_UNIT, interestPeriod)) {
    return null;
  }
  const iconName = icon !== undefined && isIoniconName(icon) ? icon : null;
  const row: TAllFields<BackupAccount> = {
    id,
    name,
    type,
    sortOrder: sortOrder ?? 0,
    interestRate: interestRate ?? null,
    interestPeriod: interestPeriod ?? null,
    taxRate: taxRate ?? null,
    interestAccruedThrough: interestAccruedThrough ?? null,
    creditLimit: creditLimit ?? null,
    statementDay: statementDay ?? null,
    dueDay: dueDay ?? null,
    reminderDaysBefore: reminderDaysBefore ?? null,
    color: color ?? null,
    icon: iconName,
    logoUri: logoUri ?? null,
    bank: bank ?? null,
    archivedAt: archivedAt ?? null,
    createdAt,
  };
  return row;
}
