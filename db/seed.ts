import { getDB } from "@/db/schema";
import { insertWithId } from "@/db/expenses";
import { insertWithId as insertLoanWithId } from "@/db/loans";
import { insert as insertTransaction } from "@/db/accountTransactions";
import { CASH_ACCOUNT_ID } from "@/constants/accounts";
import dayjs from "dayjs";
import { hasCycleIn } from "@/utils/dateHelpers";
import { loanOutChanges } from "@/utils/loans/loanOutChanges";
import type { Expense, TLoanInterest } from "@/types";

// ponytail: dev-only dummy data. Triggered by the "Seed dummy data" button in
// the __DEV__ Dev Tools section of app/settings.tsx (hidden in prod builds).
// Remove this block + that button when you're done demoing.
const DUMMY: Omit<Expense, "createdAt">[] = [
  { id: "seed-01", name: "Rent", category: "Housing", amount: 1500, dueDay: 1, recurrence: "monthly", status: "unpaid", isVariable: false },
  { id: "seed-02", name: "Electricity", category: "Utilities", amount: 85, dueDay: 5, recurrence: "monthly", status: "unpaid", isVariable: true },
  { id: "seed-03", name: "Netflix", category: "Subscriptions", amount: 15.99, dueDay: 12, recurrence: "monthly", status: "unpaid", isVariable: false },
  { id: "seed-04", name: "Spotify", category: "Subscriptions", amount: 9.99, dueDay: 8, recurrence: "monthly", status: "unpaid", isVariable: false },
  { id: "seed-05", name: "Car Insurance", category: "Insurance", amount: 120, dueDay: 15, recurrence: "monthly", status: "unpaid", isVariable: false },
  { id: "seed-06", name: "Gym", category: "Health", amount: 40, dueDay: 3, recurrence: "monthly", status: "unpaid", isVariable: false },
  { id: "seed-07", name: "Internet", category: "Utilities", amount: 60, dueDay: 20, recurrence: "monthly", status: "unpaid", isVariable: false },
  { id: "seed-08", name: "Phone", category: "Utilities", amount: 45, dueDay: 18, recurrence: "monthly", status: "unpaid", isVariable: false },
  { id: "seed-09", name: "Groceries", category: "Food", amount: 400, dueDay: 25, recurrence: "monthly", status: "unpaid", isVariable: true },
  { id: "seed-10", name: "Student Loan", category: "Debt", amount: 250, dueDay: 28, recurrence: "monthly", status: "unpaid", isVariable: false },
  { id: "seed-11", name: "Amazon Prime", category: "Subscriptions", amount: 139, dueDay: 10, recurrence: "yearly", status: "unpaid", isVariable: false },
  { id: "seed-12", name: "Coffee run", category: "Food", amount: 6, dueDay: 9, recurrence: "one-off", status: "paid", isVariable: false },
  { id: "seed-13", name: "New headphones", category: "Other", amount: 199, dueDay: 2, recurrence: "one-off", status: "paid", isVariable: false },
  { id: "seed-14", name: "Water", category: "Utilities", amount: 30, dueDay: 22, recurrence: "monthly", status: "unpaid", isVariable: true },
  { id: "seed-15", name: "YouTube Premium", category: "Subscriptions", amount: 13.99, dueDay: 24, recurrence: "monthly", status: "unpaid", isVariable: false },
  { id: "seed-16", name: "Health Insurance", category: "Insurance", amount: 210, dueDay: 26, recurrence: "monthly", status: "unpaid", isVariable: false },
  { id: "seed-17", name: "Parking", category: "Transport", amount: 75, dueDay: 27, recurrence: "monthly", status: "unpaid", isVariable: false },
  { id: "seed-18", name: "iCloud", category: "Subscriptions", amount: 2.99, dueDay: 29, recurrence: "monthly", status: "unpaid", isVariable: false },
  { id: "seed-19", name: "HOA Dues", category: "Housing", amount: 90, dueDay: 30, recurrence: "monthly", status: "unpaid", isVariable: false },
  { id: "seed-20", name: "Savings Transfer", category: "Other", amount: 300, dueDay: 31, recurrence: "monthly", status: "unpaid", isVariable: false },
  { id: "seed-21", name: "Gas", category: "Transport", amount: 110, dueDay: 2, recurrence: "monthly", status: "unpaid", isVariable: true },
  { id: "seed-22", name: "Pet Food", category: "Food", amount: 55, dueDay: 4, recurrence: "monthly", status: "unpaid", isVariable: false },
  { id: "seed-23", name: "Pharmacy", category: "Health", amount: 35, dueDay: 6, recurrence: "monthly", status: "unpaid", isVariable: true },
];

// Insert dummy expenses + backfill paid month-history. Idempotent: insertWithId
// is INSERT OR IGNORE on the fixed seed-NN ids, so re-running never duplicates.
async function seed(expenses: Omit<Expense, "createdAt">[]): Promise<void> {
  const createdAt = new Date().toISOString();
  // Recurring plans start two months back so the seeded history months count.
  const start = dayjs().subtract(2, "month");
  const full: Expense[] = expenses.map((e) =>
    e.recurrence === "one-off"
      ? { ...e, createdAt }
      : { ...e, createdAt, startYear: start.year(), startMonth: start.month() }
  );
  for (const e of full) await insertWithId(e);
  // Give recurring expenses a few months of paid history for KPI variety.
  await seedTestData(full.filter((e) => e.recurrence !== "one-off"));
}

export async function seedRecurring(): Promise<void> {
  await seed(DUMMY.filter((e) => e.recurrence !== "one-off"));
}

export async function seedOneOff(): Promise<void> {
  await seed(DUMMY.filter((e) => e.recurrence === "one-off"));
}

function randomAmount(): number {
  return Math.round((200 + Math.random() * 4800) * 100) / 100;
}

function randomStatus(): "paid" | "unpaid" {
  return Math.random() > 0.4 ? "paid" : "unpaid";
}

// Fake "paid on" timestamp for dummy history: a random day within that month,
// clamped to today for the current month (can't pay in the future). Dummy data only.
function randomPaidAt(year: number, month: number): string {
  const now = new Date();
  const isCurrent = year === now.getFullYear() && month === now.getMonth();
  const maxDay = isCurrent ? now.getDate() : 28;
  const day = 1 + Math.floor(Math.random() * maxDay);
  return new Date(year, month, day).toISOString();
}

export async function seedTestData(expenses: Expense[]): Promise<void> {
  const db = await getDB();
  const now = new Date();

  const months = [
    { year: now.getFullYear(), month: now.getMonth() },
    {
      year: now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear(),
      month: now.getMonth() === 0 ? 11 : now.getMonth() - 1,
    },
    {
      year: now.getMonth() <= 1 ? now.getFullYear() - 1 : now.getFullYear(),
      month: now.getMonth() <= 1 ? now.getMonth() + 10 : now.getMonth() - 2,
    },
  ];

  for (const expense of expenses) {
    for (let i = 0; i < months.length; i++) {
      const { year, month } = months[i];
      if (!hasCycleIn(expense, year, month)) {
        continue;
      }
      const status = i === 0 ? randomStatus() : "paid";
      // Variable months carry their own amount; paid fixed months record what they cost.
      const amount = expense.isVariable ? randomAmount() : status === "paid" ? expense.amount : null;
      const paidAt = status === "paid" ? randomPaidAt(year, month) : null;
      await db.runAsync(
        `INSERT OR REPLACE INTO expense_months (expense_id, year, month, status, amount, paid_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [expense.id, year, month, status, amount, paidAt]
      );
    }
  }
}

// oneOff=false clears every recurring row; oneOff=true clears one-off rows.
// Mirrors the seedRecurring/seedOneOff split. Also drops orphaned expense_months.
async function clearByRecurrence(oneOff: boolean): Promise<void> {
  const db = await getDB();
  const op = oneOff ? "=" : "!=";
  await db.runAsync(
    `DELETE FROM expense_months WHERE expense_id IN (SELECT id FROM expenses WHERE recurrence ${op} 'one-off')`
  );
  await db.runAsync(`DELETE FROM expenses WHERE recurrence ${op} 'one-off'`);
}

export async function clearRecurring(): Promise<void> {
  await clearByRecurrence(false);
}

export async function clearOneOff(): Promise<void> {
  await clearByRecurrence(true);
}

const DUMMY_LOANS: [
  borrower: string,
  principal: number,
  daysAgo: number,
  interest: TLoanInterest,
  isLentBeforeRecur?: boolean,
][] = [
  ["Ana", 5000, 10, { type: "none" }],
  ["Ana", 1500, 45, { type: "fixed", amount: 200 }],
  ["Ben", 12000, 90, { type: "monthly_balance", rate: 3 }],
  ["Carla", 800, 5, { type: "none" }],
  ["Dan", 3000, 30, { type: "percent_once", rate: 10 }],
  ["Ella", 20000, 120, { type: "monthly_principal", rate: 2 }, true],
  ["Ben", 2500, 15, { type: "none" }],
  ["Fritz", 650, 3, { type: "none" }],
  ["Gina", 4200, 60, { type: "fixed", amount: 500 }],
  ["Hector", 1000, 20, { type: "none" }],
];

export async function seedLoans(): Promise<void> {
  await clearSeedLoans();
  const createdAt = new Date().toISOString();
  for (const [index, [borrower, principal, daysAgo, interest, isLentBeforeRecur]] of DUMMY_LOANS.entries()) {
    const loan = {
      id: `seed-loan-${index + 1}`,
      borrower,
      principal,
      accountId: isLentBeforeRecur ? null : CASH_ACCOUNT_ID,
      lentAt: dayjs().subtract(daysAgo, "day").startOf("day").toISOString(),
      interest,
      note: null,
      createdAt,
      revertedAt: null,
      photos: [],
    };
    await insertLoanWithId(loan);
    for (const { accountId, amount } of loanOutChanges(loan)) {
      await insertTransaction({
        accountId, kind: "loan_out", amount, expenseId: null, cycleYear: null,
        cycleMonth: null, transferId: null, note: null, category: null, loanId: loan.id, reversesId: null, repaymentId: null, isStatementAware: false, createdAt: loan.lentAt,
      });
    }
  }
}

export async function clearSeedLoans(): Promise<void> {
  const db = await getDB();
  await db.runAsync("DELETE FROM account_transactions WHERE loan_id LIKE 'seed-loan-%'");
  await db.runAsync("DELETE FROM loans WHERE id LIKE 'seed-loan-%'");
}
