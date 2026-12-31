import { LOAN_INTEREST_TYPE_LABEL, type Loan, type TLoanInterest } from "@/types";
import { isArrayOf, isFiniteNumber, isKeyOf, isOptional, isRecord, isString } from "@/utils/backup/guards";
import type { TAllFields } from "@/utils/backup/types";

function parseInterest(value: unknown): TLoanInterest | null {
  if (!isRecord(value)) {
    return null;
  }
  const { type, amount, rate } = value;
  if (!isKeyOf(LOAN_INTEREST_TYPE_LABEL, type)) {
    return null;
  }
  if (type === "none") {
    return { type };
  }
  if (type === "fixed") {
    return isFiniteNumber(amount) ? { type, amount } : null;
  }
  return isFiniteNumber(rate) ? { type, rate } : null;
}

export function parseLoan(value: unknown): Loan | null {
  if (!isRecord(value)) {
    return null;
  }
  const { id, borrower, principal, accountId, lentAt, interest, note, createdAt, revertedAt, photos } = value;
  if (
    !isString(id) ||
    !isString(borrower) ||
    !isString(lentAt) ||
    !isString(createdAt) ||
    !isFiniteNumber(principal) ||
    !(accountId === null || isString(accountId))
  ) {
    return null;
  }
  const parsedInterest = parseInterest(interest);
  if (parsedInterest === null) {
    return null;
  }
  if (!isOptional(note, isString) || !isOptional(revertedAt, isString)) {
    return null;
  }
  if (photos !== undefined && photos !== null && !isArrayOf(photos, isString)) {
    return null;
  }
  const row: TAllFields<Loan> = {
    id,
    borrower,
    principal,
    accountId,
    lentAt,
    interest: parsedInterest,
    note: note ?? null,
    createdAt,
    revertedAt: revertedAt ?? null,
    photos: photos ?? [],
  };
  return row;
}
