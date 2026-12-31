// Primitive type guards for parsing untrusted backup JSON. Each narrows `unknown` without a cast.

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isString(value: unknown): value is string {
  return typeof value === "string";
}

export function isBoolean(value: unknown): value is boolean {
  return typeof value === "boolean";
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value);
}

export function isIntegerIn(min: number, max: number): (value: unknown) => value is number {
  return (value: unknown): value is number => isInteger(value) && value >= min && value <= max;
}

export const isMonthIndex = isIntegerIn(0, 11);

export const isDayOfMonth = isIntegerIn(1, 31);

export function isOptional<T>(value: unknown, isItem: (item: unknown) => item is T): value is T | null | undefined {
  return value === undefined || value === null || isItem(value);
}

export function isOneOf<T extends string>(options: readonly T[], value: unknown): value is T {
  return options.some((option) => option === value);
}

export function isKeyOf<T extends object>(record: T, value: unknown): value is keyof T {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(record, value);
}

export function isArrayOf<T>(value: unknown, isItem: (item: unknown) => item is T): value is T[] {
  return Array.isArray(value) && value.every(isItem);
}
