import dayjs from "dayjs";
import type { SQLiteDatabase } from "expo-sqlite";
import { getDB } from "@/db/schema";
import { touchCategory } from "@/db/categories";
import { newId } from "@/db/accountTransactions";
import type { Expense, Status } from "@/types";
import { installmentEndMonth } from "@/utils/expenses/installments/installmentEndMonth";
import { isInstallment } from "@/utils/expenses/installments/isInstallment";
import type { TPlanColumns } from "@/utils/expenses/installments/installmentRevision";

const COLUMNS =
  "id, name, category, amount, dueDay, recurrence, status, is_variable, reminder_days_before, notes, createdAt, paid_date, start_year, start_month, end_year, end_month, account_id, installment_months, installment_total";
const PLACEHOLDERS = COLUMNS.split(", ").map(() => "?").join(", ");

export type ExpenseFields = Omit<Expense, "id" | "createdAt">;

// One-offs have no schedule. A new recurring plan without a start month starts in the month it's created.
// An installment plan with no end gets the month its last installment falls in; an explicit end is kept.
function scheduleOf(e: ExpenseFields, createdAt?: string) {
  if (e.recurrence === "one-off") {
    return { startYear: null, startMonth: null, endYear: null, endMonth: null, installmentMonths: null, installmentTotal: null };
  }
  const hasStart = e.startYear != null && e.startMonth != null;
  const created = createdAt != null && !hasStart ? dayjs(createdAt) : null;
  const startYear = created ? created.year() : e.startYear ?? null;
  const startMonth = created ? created.month() : e.startMonth ?? null;
  let endYear = e.endYear ?? null;
  let endMonth = e.endMonth ?? null;
  if (!isInstallment(e)) {
    return { startYear, startMonth, endYear, endMonth, installmentMonths: null, installmentTotal: null };
  }
  if ((endYear == null || endMonth == null) && startYear != null && startMonth != null) {
    ({ endYear, endMonth } = installmentEndMonth(startYear, startMonth, e.installmentMonths));
  }
  return { startYear, startMonth, endYear, endMonth, installmentMonths: e.installmentMonths, installmentTotal: e.installmentTotal };
}

// The row's values, in COLUMNS order.
function valuesOf(e: Expense) {
  return [e.id, e.name, e.category, e.amount, e.dueDay, e.recurrence, e.status, e.isVariable ? 1 : 0, e.reminderDaysBefore ?? null, e.notes ?? null, e.createdAt, e.paidDate ?? null, e.startYear ?? null, e.startMonth ?? null, e.endYear ?? null, e.endMonth ?? null, e.accountId ?? null, e.installmentMonths ?? null, e.installmentTotal ?? null];
}

export async function getAll(): Promise<Expense[]> {
  const db = await getDB();
  const rows = await db.getAllAsync<{
    id: string; name: string; category: string; amount: number | null;
    dueDay: number; recurrence: string; status: string; is_variable: number;
    reminder_days_before: number | null; notes: string | null; createdAt: string;
    paid_date: string | null; start_year: number | null; start_month: number | null;
    end_year: number | null; end_month: number | null; account_id: string | null;
    installment_months: number | null; installment_total: number | null;
  }>(`SELECT ${COLUMNS} FROM expenses ORDER BY dueDay ASC`);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    category: r.category,
    amount: r.amount,
    dueDay: r.dueDay,
    recurrence: r.recurrence as Expense["recurrence"],
    status: r.status as Status,
    isVariable: r.is_variable === 1,
    reminderDaysBefore: r.reminder_days_before ?? null,
    notes: r.notes ?? undefined,
    createdAt: r.createdAt,
    paidDate: r.paid_date ?? null,
    startYear: r.start_year ?? null,
    startMonth: r.start_month ?? null,
    endYear: r.end_year ?? null,
    endMonth: r.end_month ?? null,
    accountId: r.account_id ?? null,
    installmentMonths: r.installment_months ?? null,
    installmentTotal: r.installment_total ?? null,
  }));
}

// Builds a new expense without saving it, so its id can link the rows written with it.
export function newExpense(e: ExpenseFields): Expense {
  const createdAt = new Date().toISOString();
  // Regular (one-off) expenses represent money already spent → auto-paid.
  const status: Status = e.recurrence === "one-off" ? "paid" : (e.status ?? "unpaid");
  // One-offs carry a paid date (defaults to today); recurring never do.
  const paidDate: string | null =
    e.recurrence === "one-off" ? (e.paidDate ?? createdAt) : null;
  return { ...e, id: newId(), createdAt, status, paidDate, ...scheduleOf(e, createdAt), accountId: e.accountId ?? null };
}

export async function insert(txn: SQLiteDatabase, e: Expense): Promise<void> {
  await txn.runAsync(
    `INSERT INTO expenses (${COLUMNS}) VALUES (${PLACEHOLDERS})`,
    valuesOf(e)
  );
  await touchCategory({ name: e.category, at: e.createdAt, db: txn });
}

// Restores an expense from a backup. Pass the import's transaction as `db`; returns 1 when added, 0 when it
// already existed. The row is normalized like a new one (a missing installment end is filled in, stray plan fields
// are dropped).
export async function insertWithId(e: Expense, db?: SQLiteDatabase): Promise<number> {
  const conn = db ?? (await getDB());
  const result = await conn.runAsync(
    `INSERT OR IGNORE INTO expenses (${COLUMNS}) VALUES (${PLACEHOLDERS})`,
    valuesOf({ ...e, ...scheduleOf(e) })
  );
  await touchCategory({ name: e.category, at: e.createdAt, db: conn });
  return result.changes;
}

// The plan fields the current row holds: from the DB row in `update`, from the in-memory expense in the context.
export type StoredPlan = Pick<Expense, "installmentMonths" | "installmentTotal" | "endYear" | "endMonth">;

// What `update` writes for the schedule and plan columns (the same shape the context must hold in memory).
// A caller that leaves both plan fields out didn't say anything about the plan (the edit form omits them), so the
// stored plan and its end carry over; an explicit null still clears it, and a non-monthly row never keeps one.
const omitsPlan = (e: ExpenseFields) =>
  e.recurrence === "monthly" && e.installmentMonths === undefined && e.installmentTotal === undefined;

export function planFieldsForUpdate(stored: StoredPlan | null, e: ExpenseFields) {
  if (!omitsPlan(e) || !stored || stored.installmentMonths == null) {
    return scheduleOf(e);
  }
  const hasEnd = e.endYear != null && e.endMonth != null;
  return scheduleOf({
    ...e,
    installmentMonths: stored.installmentMonths,
    installmentTotal: stored.installmentTotal ?? null,
    endYear: hasEnd ? e.endYear : stored.endYear ?? null,
    endMonth: hasEnd ? e.endMonth : stored.endMonth ?? null,
  });
}

export async function update(txn: SQLiteDatabase, id: string, e: ExpenseFields): Promise<void> {
  // Only a keyless monthly edit needs the stored plan, so only that one reads it.
  const row = omitsPlan(e)
    ? await txn.getFirstAsync<{
        installment_months: number | null; installment_total: number | null; end_year: number | null; end_month: number | null;
      }>("SELECT installment_months, installment_total, end_year, end_month FROM expenses WHERE id = ?", [id])
    : null;
  const schedule = planFieldsForUpdate(
    row
      ? { installmentMonths: row.installment_months, installmentTotal: row.installment_total, endYear: row.end_year, endMonth: row.end_month }
      : null,
    e
  );
  await txn.runAsync(
    `UPDATE expenses SET name=?, category=?, amount=?, dueDay=?, recurrence=?, status=?, is_variable=?, reminder_days_before=?, notes=?, paid_date=?, start_year=?, start_month=?, end_year=?, end_month=?, account_id=?, installment_months=?, installment_total=? WHERE id=?`,
    [e.name, e.category, e.amount, e.dueDay, e.recurrence, e.status, e.isVariable ? 1 : 0, e.reminderDaysBefore ?? null, e.notes ?? null, e.recurrence === "one-off" ? (e.paidDate ?? null) : null, schedule.startYear, schedule.startMonth, schedule.endYear, schedule.endMonth, e.accountId ?? null, schedule.installmentMonths, schedule.installmentTotal, id]
  );
  await touchCategory({ name: e.category, db: txn });
}

// Deletes the expense; its months go with it (ON DELETE CASCADE).
export async function remove(txn: SQLiteDatabase, id: string): Promise<void> {
  await txn.runAsync("DELETE FROM expenses WHERE id = ?", [id]);
}

// Writes the five canonical plan columns verbatim.
export async function setPlanColumns(txn: SQLiteDatabase, id: string, columns: TPlanColumns): Promise<void> {
  await txn.runAsync(
    "UPDATE expenses SET end_year=?, end_month=?, installment_months=?, installment_total=?, amount=? WHERE id=?",
    [columns.endYear, columns.endMonth, columns.installmentMonths, columns.installmentTotal, columns.amount, id]
  );
}
