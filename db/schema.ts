import * as SQLite from "expo-sqlite";
import dayjs from "dayjs";
import { CASH_ACCOUNT_ID } from "@/constants/accounts";
import { TRANSFER_CATEGORY } from "@/constants/categories";
import { withWriteTransaction } from "@/db/withWriteTransaction";
import { cacheResolved } from "@/utils/cacheResolved";
import { chunk, groupBy } from "@/utils/collections";
import { inferStartMonth } from "@/utils/dateHelpers";
import type { Expense, Status } from "@/types";

const REPAYMENT_OWNER_SQL = "IFNULL(l.borrower, 'loan:' || IFNULL(t.loan_id, t.id))";

const loadDatabase = cacheResolved(openDatabase);

export function getDB(): Promise<SQLite.SQLiteDatabase> {
  return loadDatabase();
}

async function openDatabase(): Promise<SQLite.SQLiteDatabase> {
  const database = await SQLite.openDatabaseAsync("recur.db");
  try {
    await initDatabase(database);
  } catch (error) {
    try {
      await database.closeAsync();
    } catch (closeError) {
      console.error("Closing the database after a failed start failed", closeError);
    }
    throw error;
  }
  return database;
}

async function initDatabase(db: SQLite.SQLiteDatabase): Promise<void> {
  await db.execAsync(`PRAGMA journal_mode = WAL;`);
  await db.execAsync(`PRAGMA foreign_keys = ON;`);
  await db.execAsync("PRAGMA busy_timeout = 5000;");

  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS expenses (
      id          TEXT PRIMARY KEY NOT NULL,
      name        TEXT NOT NULL,
      category    TEXT NOT NULL,
      amount      REAL,
      dueDay      INTEGER NOT NULL DEFAULT 1,
      recurrence  TEXT NOT NULL,
      status      TEXT NOT NULL DEFAULT 'unpaid',
      notes       TEXT,
      createdAt   TEXT NOT NULL
    );
  `);
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS categories (
      name       TEXT PRIMARY KEY NOT NULL
    );
  `);
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS prefs (
      key   TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );
  `);
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS expense_months (
      expense_id  TEXT NOT NULL,
      year        INTEGER NOT NULL,
      month       INTEGER NOT NULL,
      status      TEXT NOT NULL DEFAULT 'unpaid',
      PRIMARY KEY (expense_id, year, month),
      FOREIGN KEY (expense_id) REFERENCES expenses(id) ON DELETE CASCADE
    );
  `);

  // Legacy: amount is already nullable in the canonical CREATE TABLE above.
  const amountNullMigrated = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM prefs WHERE key = 'migrated_amount_nullable_v1'"
  );
  if (!amountNullMigrated) {
    await db.runAsync(
      "INSERT OR REPLACE INTO prefs (key, value) VALUES ('migrated_amount_nullable_v1', '1')"
    );
  }

  // One-time migration: seed expense_months for currently-paid recurring expenses
  const migrated = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM prefs WHERE key = 'migrated_expense_months_v1'"
  );
  if (!migrated) {
    const today = new Date();
    const year = today.getFullYear();
    const month = today.getMonth(); // 0-based
    await db.runAsync(
      `INSERT OR IGNORE INTO expense_months (expense_id, year, month, status)
       SELECT id, ?, ?, status FROM expenses WHERE status = 'paid' AND recurrence != 'one-off'`,
      [year, month]
    );
    await db.runAsync(
      "INSERT OR REPLACE INTO prefs (key, value) VALUES ('migrated_expense_months_v1', '1')"
    );
  }

  // Migration: add id + sort_order to categories if missing
  const catCols = await db.getAllAsync<{ name: string }>("PRAGMA table_info(categories)");
  const hasId = catCols.some((c) => c.name === "id");
  if (!hasId) {
    await db.execAsync(`ALTER TABLE categories ADD COLUMN id TEXT NOT NULL DEFAULT ''`);
    const rows = await db.getAllAsync<{ name: string }>("SELECT name FROM categories");
    for (const row of rows) {
      const uuid = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      await db.runAsync("UPDATE categories SET id = ? WHERE name = ?", [uuid, row.name]);
    }
  }
  const hasSortOrder = catCols.some((c) => c.name === "sort_order");
  if (!hasSortOrder) {
    await db.execAsync(`ALTER TABLE categories ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0`);
    // Backfill preset order for existing rows
    const existing = await db.getAllAsync<{ name: string }>("SELECT name FROM categories ORDER BY name ASC");
    for (let i = 0; i < existing.length; i++) {
      await db.runAsync("UPDATE categories SET sort_order = ? WHERE name = ?", [i, existing[i].name]);
    }
  }

  // Legacy: dueDate column was removed. All queries in db/expenses.ts enumerate columns explicitly so a residual column is inert.
  const dueDateMigrated = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM prefs WHERE key = 'migrated_remove_duedate_v1'"
  );
  if (!dueDateMigrated) {
    await db.runAsync(
      "INSERT OR REPLACE INTO prefs (key, value) VALUES ('migrated_remove_duedate_v1', '1')"
    );
  }

  // Migration: add is_variable to expenses
  const isVariableMigrated = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM prefs WHERE key = 'migrated_expenses_is_variable_v1'"
  );
  if (!isVariableMigrated) {
    await db.execAsync(`ALTER TABLE expenses ADD COLUMN is_variable INTEGER NOT NULL DEFAULT 0`);
    await db.runAsync(
      "INSERT OR REPLACE INTO prefs (key, value) VALUES ('migrated_expenses_is_variable_v1', '1')"
    );
  }

  // Migration: add amount to expense_months
  const monthAmountMigrated = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM prefs WHERE key = 'migrated_expense_months_amount_v1'"
  );
  if (!monthAmountMigrated) {
    await db.execAsync(`ALTER TABLE expense_months ADD COLUMN amount REAL`);
    await db.runAsync(
      "INSERT OR REPLACE INTO prefs (key, value) VALUES ('migrated_expense_months_amount_v1', '1')"
    );
  }

  // Migration: add reminder_days_before to expenses
  const reminderDaysMigrated = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM prefs WHERE key = 'migrated_reminder_days_before_v1'"
  );
  if (!reminderDaysMigrated) {
    await db.execAsync(`ALTER TABLE expenses ADD COLUMN reminder_days_before INTEGER DEFAULT NULL`);
    await db.runAsync(
      "INSERT OR REPLACE INTO prefs (key, value) VALUES ('migrated_reminder_days_before_v1', '1')"
    );
  }

  // Migration: add paid_date to expenses (when a one-off was paid)
  const paidDateMigrated = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM prefs WHERE key = 'migrated_paid_date_v1'"
  );
  if (!paidDateMigrated) {
    await db.execAsync(`ALTER TABLE expenses ADD COLUMN paid_date TEXT`);
    // Backfill existing paid one-offs so they have a sensible paid date (use createdAt).
    await db.runAsync(
      `UPDATE expenses SET paid_date = createdAt WHERE recurrence = 'one-off' AND status = 'paid' AND paid_date IS NULL`
    );
    await db.runAsync(
      "INSERT OR REPLACE INTO prefs (key, value) VALUES ('migrated_paid_date_v1', '1')"
    );
  }

  // Migration: add paid_at to expense_months (when a recurring month was marked paid)
  const monthPaidAtMigrated = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM prefs WHERE key = 'migrated_expense_months_paid_at_v1'"
  );
  if (!monthPaidAtMigrated) {
    await db.execAsync(`ALTER TABLE expense_months ADD COLUMN paid_at TEXT`);
    // Existing paid months have no recorded timestamp; leave NULL — the UI falls back to the month's due date.
    await db.runAsync(
      "INSERT OR REPLACE INTO prefs (key, value) VALUES ('migrated_expense_months_paid_at_v1', '1')"
    );
  }

  // Migration: add end_year / end_month to expenses (recurring end month)
  const endMigrated = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM prefs WHERE key = 'migrated_expense_end_v1'"
  );
  if (!endMigrated) {
    await db.execAsync(`ALTER TABLE expenses ADD COLUMN end_year INTEGER`);
    await db.execAsync(`ALTER TABLE expenses ADD COLUMN end_month INTEGER`);
    await db.runAsync(
      "INSERT OR REPLACE INTO prefs (key, value) VALUES ('migrated_expense_end_v1', '1')"
    );
  }

  // Migration: add start_year / start_month to expenses (first month with a cycle; yearly anniversary month).
  // Existing rows are filled in by backfillHistory once every table exists.
  const expenseStartCols = await db.getAllAsync<{ name: string }>("PRAGMA table_info(expenses)");
  if (!expenseStartCols.some((c) => c.name === "start_year")) {
    await db.execAsync("ALTER TABLE expenses ADD COLUMN start_year INTEGER");
    await db.execAsync("ALTER TABLE expenses ADD COLUMN start_month INTEGER");
  }

  // Migration: add installment_months / installment_total to expenses (card installment plans; NULL = not a plan).
  // One guard per column so an app killed between the two ALTERs still adds the second on the next launch.
  const expenseInstallmentCols = await db.getAllAsync<{ name: string }>("PRAGMA table_info(expenses)");
  if (!expenseInstallmentCols.some((c) => c.name === "installment_months")) {
    await db.execAsync("ALTER TABLE expenses ADD COLUMN installment_months INTEGER");
  }
  if (!expenseInstallmentCols.some((c) => c.name === "installment_total")) {
    await db.execAsync("ALTER TABLE expenses ADD COLUMN installment_total REAL");
  }

  // Migration: add last_used_at to categories (recency-based picker sort).
  // NULL = never used; backfilled from existing expense history (most recent use per category).
  const catLastUsedMigrated = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM prefs WHERE key = 'migrated_category_last_used_v1'"
  );
  if (!catLastUsedMigrated) {
    await db.execAsync(`ALTER TABLE categories ADD COLUMN last_used_at TEXT`);
    await db.runAsync(
      `UPDATE categories SET last_used_at = (
         SELECT MAX(createdAt) FROM expenses WHERE expenses.category = categories.name
       )`
    );
    await db.runAsync(
      "INSERT OR REPLACE INTO prefs (key, value) VALUES ('migrated_category_last_used_v1', '1')"
    );
  }

  const catKindCols = await db.getAllAsync<{ name: string }>("PRAGMA table_info(categories)");
  if (!catKindCols.some((c) => c.name === "kind")) {
    await withWriteTransaction(db, async (txn) => {
      await txn.execAsync(`
        CREATE TABLE categories_v2 (
          name          TEXT NOT NULL,
          id            TEXT NOT NULL DEFAULT '',
          sort_order    INTEGER NOT NULL DEFAULT 0,
          last_used_at  TEXT,
          kind          TEXT NOT NULL DEFAULT 'expense'
        );
        INSERT INTO categories_v2 (rowid, name, id, sort_order, last_used_at)
          SELECT rowid, name, id, sort_order, last_used_at FROM categories;
        DROP TABLE categories;
        ALTER TABLE categories_v2 RENAME TO categories;
      `);
    });
  }

  // Enforce one row per (kind, name). Older installs never had this enforced, so the
  // INSERT OR IGNORE preset seed below re-added presets every launch and they accumulated
  // (e.g. two 'Utilities' rows) → duplicate keys in the category list. Dedup once (keep the
  // lowest rowid per kind+name), then add a UNIQUE index so the seed/inserts can't dup again.
  // Must run BEFORE the seed so its OR IGNORE has the index to conflict on.
  await db.runAsync(
    "DELETE FROM categories WHERE rowid NOT IN (SELECT MIN(rowid) FROM categories GROUP BY kind, name)"
  );
  await db.execAsync("DROP INDEX IF EXISTS idx_categories_name");
  await db.execAsync("CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_kind_name ON categories(kind, name)");

  // Seed presets — id uses the name slug as a stable value for presets
  await db.execAsync(`
    INSERT OR IGNORE INTO categories (id, name, sort_order, kind) VALUES
      ('preset-housing','Housing',0,'expense'),('preset-utilities','Utilities',1,'expense'),
      ('preset-insurance','Insurance',2,'expense'),('preset-subscriptions','Subscriptions',3,'expense'),
      ('preset-transport','Transport',4,'expense'),('preset-food','Food',5,'expense'),
      ('preset-health','Health',6,'expense'),('preset-entertainment','Entertainment',7,'expense'),
      ('preset-education','Education',8,'expense'),('preset-savings','Savings',9,'expense'),
      ('preset-debt','Debt',10,'expense'),('preset-other','Other',11,'expense');
  `);
  await db.execAsync(`
    INSERT OR IGNORE INTO categories (id, name, sort_order, kind) VALUES
      ('preset-income-salary','Salary',0,'income'),('preset-income-freelance','Freelance',1,'income'),
      ('preset-income-business','Business',2,'income'),('preset-income-gift','Gift',3,'income'),
      ('preset-income-refund','Refund',4,'income'),('preset-income-interest','Interest',5,'income'),
      ('preset-income-other','Other',6,'income'),('preset-income-overpayment','Overpayment',7,'income'),
      ('preset-income-transfer','Transfer',8,'income');
  `);

  const accountsMigrated = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM prefs WHERE key = 'migrated_accounts_v2'"
  );
  if (!accountsMigrated) {
    const oldCols = await db.getAllAsync<{ name: string }>("PRAGMA table_info(accounts)");
    if (oldCols.length > 0 && !oldCols.some((c) => c.name === "interest_rate")) {
      await db.execAsync("ALTER TABLE accounts RENAME TO accounts_v1");
    }
  }
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS accounts (
      id                TEXT PRIMARY KEY NOT NULL,
      name              TEXT NOT NULL,
      type              TEXT NOT NULL,
      sort_order        INTEGER NOT NULL DEFAULT 0,
      interest_rate     REAL,
      interest_period   TEXT,
      tax_rate          REAL,
      interest_accrued_through TEXT,
      credit_limit      REAL,
      statement_day     INTEGER,
      due_day           INTEGER,
      created_at        TEXT NOT NULL,
      color             TEXT,
      icon              TEXT,
      logo_uri          TEXT,
      bank              TEXT
    );
  `);
  const accountCols = await db.getAllAsync<{ name: string }>("PRAGMA table_info(accounts)");
  if (!accountCols.some((c) => c.name === "color")) {
    await db.execAsync("ALTER TABLE accounts ADD COLUMN color TEXT");
    await db.execAsync("ALTER TABLE accounts ADD COLUMN icon TEXT");
    await db.execAsync("ALTER TABLE accounts ADD COLUMN logo_uri TEXT");
  }
  if (!accountCols.some((c) => c.name === "bank")) {
    await db.execAsync("ALTER TABLE accounts ADD COLUMN bank TEXT");
  }
  if (!accountCols.some((c) => c.name === "archived_at")) {
    await db.execAsync("ALTER TABLE accounts ADD COLUMN archived_at TEXT");
  }
  if (!accountCols.some((c) => c.name === "reminder_days_before")) {
    await db.execAsync("ALTER TABLE accounts ADD COLUMN reminder_days_before INTEGER");
  }
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS account_transactions (
      id           TEXT PRIMARY KEY NOT NULL,
      account_id   TEXT NOT NULL,
      kind         TEXT NOT NULL,
      amount       REAL NOT NULL,
      expense_id   TEXT,
      cycle_year   INTEGER,
      cycle_month  INTEGER,
      transfer_id  TEXT,
      note         TEXT,
      category     TEXT,
      loan_id      TEXT,
      created_at   TEXT NOT NULL,
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );
  `);
  const txnCols = await db.getAllAsync<{ name: string }>("PRAGMA table_info(account_transactions)");
  if (!txnCols.some((c) => c.name === "category")) {
    await db.execAsync("ALTER TABLE account_transactions ADD COLUMN category TEXT");
  }
  if (!txnCols.some((c) => c.name === "loan_id")) {
    await db.execAsync("ALTER TABLE account_transactions ADD COLUMN loan_id TEXT");
  }
  if (!txnCols.some((c) => c.name === "reverses_id")) {
    await db.execAsync(
      "ALTER TABLE account_transactions ADD COLUMN reverses_id TEXT REFERENCES account_transactions(id) ON DELETE CASCADE"
    );
  }
  if (!txnCols.some((c) => c.name === "repayment_id")) {
    await db.execAsync("ALTER TABLE account_transactions ADD COLUMN repayment_id TEXT");
  }
  if (!txnCols.some((c) => c.name === "statement_aware")) {
    await db.execAsync("ALTER TABLE account_transactions ADD COLUMN statement_aware INTEGER");
  }
  await db.execAsync(
    "CREATE INDEX IF NOT EXISTS idx_txn_account ON account_transactions(account_id)"
  );
  await db.execAsync(
    "CREATE INDEX IF NOT EXISTS idx_txn_reverses ON account_transactions(reverses_id)"
  );
  await db.execAsync("DROP INDEX IF EXISTS idx_txn_payment");
  await db.execAsync(
    `CREATE INDEX IF NOT EXISTS idx_txn_payment_cycle
     ON account_transactions(expense_id, cycle_year, cycle_month) WHERE kind = 'payment'`
  );
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS card_bills (
      account_id  TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      year        INTEGER NOT NULL,
      month       INTEGER NOT NULL,
      amount      REAL NOT NULL,
      PRIMARY KEY (account_id, year, month)
    );
  `);
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS loans (
      id             TEXT PRIMARY KEY NOT NULL,
      borrower       TEXT NOT NULL,
      principal      REAL NOT NULL,
      account_id     TEXT,
      lent_at        TEXT NOT NULL,
      interest_type  TEXT NOT NULL,
      interest_value REAL,
      note           TEXT,
      created_at     TEXT NOT NULL
    );
  `);
  const loanCols = await db.getAllAsync<{ name: string; notnull: number }>("PRAGMA table_info(loans)");
  if (loanCols.some((c) => c.name === "account_id" && c.notnull === 1)) {
    await withWriteTransaction(db, async (txn) => {
      await txn.execAsync(`
        CREATE TABLE IF NOT EXISTS loans_v2 (
          id             TEXT PRIMARY KEY NOT NULL,
          borrower       TEXT NOT NULL,
          principal      REAL NOT NULL,
          account_id     TEXT,
          lent_at        TEXT NOT NULL,
          interest_type  TEXT NOT NULL,
          interest_value REAL,
          note           TEXT,
          created_at     TEXT NOT NULL
        );
        INSERT OR IGNORE INTO loans_v2 (id, borrower, principal, account_id, lent_at, interest_type, interest_value, note, created_at)
          SELECT id, borrower, principal, account_id, lent_at, interest_type, interest_value, note, created_at FROM loans;
        DROP TABLE loans;
        ALTER TABLE loans_v2 RENAME TO loans;
      `);
    });
  }
  if (!loanCols.some((c) => c.name === "reverted_at")) {
    await db.execAsync("ALTER TABLE loans ADD COLUMN reverted_at TEXT");
  }
  if (!loanCols.some((c) => c.name === "photos")) {
    await db.execAsync("ALTER TABLE loans ADD COLUMN photos TEXT NOT NULL DEFAULT '[]'");
  }
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS transfer_templates (
      id                TEXT PRIMARY KEY NOT NULL,
      name              TEXT NOT NULL,
      from_account_id   TEXT NOT NULL,
      to_account_id     TEXT NOT NULL,
      amount            REAL NOT NULL,
      fee               REAL NOT NULL DEFAULT 0,
      income            REAL NOT NULL DEFAULT 0,
      income_account_id TEXT,
      note              TEXT,
      created_at        TEXT NOT NULL
    );
  `);
  if (!accountsMigrated) {
    const v1Table = await db.getFirstAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'accounts_v1'"
    );
    if (v1Table) {
      await db.runAsync(
        `INSERT OR IGNORE INTO accounts (id, name, type, sort_order, credit_limit, statement_day, due_day, created_at, interest_accrued_through)
         SELECT id, name, CASE type WHEN 'bank' THEN 'debit' ELSE type END, sort_order, credit_limit, bill_day, due_day, created_at,
                CASE type WHEN 'bank' THEN ? ELSE NULL END
         FROM accounts_v1 WHERE id != 'account-cash-default'`,
        [dayjs().format("YYYY-MM-DD")]
      );
      await db.execAsync("DROP TABLE accounts_v1");
    }
    await db.execAsync("DROP TABLE IF EXISTS account_statements");
    const expenseCols = await db.getAllAsync<{ name: string }>("PRAGMA table_info(expenses)");
    if (!expenseCols.some((c) => c.name === "account_id")) {
      await db.execAsync("ALTER TABLE expenses ADD COLUMN account_id TEXT");
    }
    if (v1Table) {
      await db.runAsync("UPDATE expenses SET account_id = NULL WHERE account_id = 'account-cash-default'");
    }
    await db.runAsync(
      "INSERT OR REPLACE INTO prefs (key, value) VALUES ('migrated_accounts_v2', '1')"
    );
  }
  await db.runAsync(
    "INSERT OR IGNORE INTO accounts (id, name, type, sort_order, created_at) VALUES (?, 'Cash', 'cash', -1, ?)",
    [CASH_ACCOUNT_ID, new Date().toISOString()]
  );
  await db.runAsync(
    `DELETE FROM accounts WHERE id = 'account-cash-default'
       AND NOT EXISTS (SELECT 1 FROM account_transactions WHERE account_id = 'account-cash-default')
       AND NOT EXISTS (SELECT 1 FROM expenses WHERE account_id = 'account-cash-default')`
  );
  await db.runAsync("DELETE FROM account_transactions WHERE account_id NOT IN (SELECT id FROM accounts)");
  await db.runAsync("DELETE FROM card_bills WHERE account_id NOT IN (SELECT id FROM accounts)");
  await backfillHistory(db);
}

// Brings rows saved by older versions (or restored from an older backup) up to the current model.
// Idempotent: each step only touches rows that still need it.
export async function backfillHistory(database: SQLite.SQLiteDatabase): Promise<void> {
  // Weekly plans were only ever scheduled monthly (every cycle is a month), so they already behaved as monthly.
  await database.runAsync("UPDATE expenses SET recurrence = 'monthly' WHERE recurrence = 'weekly'");

  const unstarted = await database.getAllAsync<{ id: string; recurrence: Expense["recurrence"]; createdAt: string }>(
    "SELECT id, recurrence, createdAt FROM expenses WHERE recurrence != 'one-off' AND (start_year IS NULL OR start_month IS NULL)"
  );
  for (const expense of unstarted) {
    const months = await database.getAllAsync<{ year: number; month: number; status: Status }>(
      "SELECT year, month, status FROM expense_months WHERE expense_id = ?",
      [expense.id]
    );
    const start = inferStartMonth({ recurrence: expense.recurrence, createdAt: expense.createdAt, months });
    await database.runAsync("UPDATE expenses SET start_year = ?, start_month = ? WHERE id = ?", [
      start.year,
      start.month,
      expense.id,
    ]);
  }

  // Paid months keep what they cost. Rows paid before that was recorded take it from their payment, else from
  // the expense's amount as it stands, which is what those months have shown until now.
  await database.runAsync(
    `UPDATE expense_months SET amount = (
       SELECT ABS(t.amount) FROM account_transactions t
       WHERE t.kind = 'payment' AND t.expense_id = expense_months.expense_id
         AND t.cycle_year = expense_months.year AND t.cycle_month = expense_months.month
         AND t.kind != 'reversal'
         AND NOT EXISTS (SELECT 1 FROM account_transactions r WHERE r.reverses_id = t.id)
     )
     WHERE status = 'paid' AND amount IS NULL`
  );
  await database.runAsync(
    `UPDATE expense_months SET amount = (
       SELECT e.amount FROM expenses e WHERE e.id = expense_months.expense_id AND e.is_variable = 0
     )
     WHERE status = 'paid' AND amount IS NULL`
  );

  await database.runAsync(
    "UPDATE account_transactions SET category = ? WHERE kind = 'income' AND transfer_id IS NOT NULL AND category IS NOT ?",
    [TRANSFER_CATEGORY, TRANSFER_CATEGORY]
  );
  await rewordBillPaymentNotes(database);

  await groupLegacyRepayments(database);
  await database.runAsync(
    `UPDATE account_transactions SET repayment_id = (
       SELECT p.repayment_id FROM account_transactions p
       WHERE p.kind = 'loan_in' AND p.repayment_id IS NOT NULL AND p.loan_id = account_transactions.loan_id
         AND p.account_id = account_transactions.account_id AND p.created_at = account_transactions.created_at
         AND p.rowid < account_transactions.rowid
       ORDER BY p.rowid DESC LIMIT 1
     )
     WHERE kind = 'income' AND repayment_id IS NULL AND loan_id IS NOT NULL AND transfer_id IS NULL
       AND EXISTS (
         SELECT 1 FROM account_transactions p
         WHERE p.kind = 'loan_in' AND p.repayment_id IS NOT NULL AND p.loan_id = account_transactions.loan_id
           AND p.account_id = account_transactions.account_id AND p.created_at = account_transactions.created_at
           AND p.rowid < account_transactions.rowid
       )`
  );
  await database.runAsync(
    `UPDATE account_transactions SET repayment_id = (
       SELECT o.repayment_id FROM account_transactions o WHERE o.id = account_transactions.reverses_id
     )
     WHERE kind = 'reversal' AND repayment_id IS NULL AND reverses_id IS NOT NULL
       AND EXISTS (
         SELECT 1 FROM account_transactions o
         WHERE o.id = account_transactions.reverses_id AND o.repayment_id IS NOT NULL
       )`
  );
}

// Bill payments saved before they had their own wording kept "Transfer to/from". Only the notes the app wrote match.
async function rewordBillPaymentNotes(database: SQLite.SQLiteDatabase): Promise<void> {
  const rewords = [
    {
      kind: "transfer",
      cardFilter: "a.type = 'credit'",
      oldNote: "'Transfer to ' || a.name",
      newNote: "a.name || ' bill payment'",
    },
    {
      kind: "transfer",
      cardFilter: "account_transactions.account_id IN (SELECT id FROM accounts WHERE type = 'credit')",
      oldNote: "'Transfer from ' || a.name",
      newNote: "'Paid from ' || a.name",
    },
    {
      kind: "fee",
      cardFilter: "a.type = 'credit'",
      oldNote: "'Fee for transfer to ' || a.name",
      newNote: "'Fee for ' || a.name || ' bill payment'",
    },
  ];
  for (const { kind, cardFilter, oldNote, newNote } of rewords) {
    const transferSide = `FROM account_transactions s JOIN accounts a ON a.id = s.account_id
      WHERE s.transfer_id = account_transactions.transfer_id AND s.kind = 'transfer' AND s.id != account_transactions.id
        AND ${cardFilter} AND account_transactions.note = ${oldNote}`;
    await database.runAsync(
      `UPDATE account_transactions SET note = (SELECT ${newNote} ${transferSide} LIMIT 1)
       WHERE kind = ? AND transfer_id IS NOT NULL AND EXISTS (SELECT 1 ${transferSide})`,
      [kind]
    );
  }
}

// One borrower payment writes its loan_in rows back to back with the same account and timestamp, at most one per
// loan. Older rows have no repayment id, so group them by that key in insert order; a loan already in the group
// starts a new one, since two payments on the same day were saved with the same timestamp.
async function groupLegacyRepayments(database: SQLite.SQLiteDatabase): Promise<void> {
  const rows = await database.getAllAsync<{ id: string; loanId: string | null; key: string }>(
    `SELECT t.id, t.loan_id AS loanId, ${REPAYMENT_OWNER_SQL} || '|' || t.account_id || '|' || t.created_at AS key
     FROM account_transactions t LEFT JOIN loans l ON l.id = t.loan_id
     WHERE t.kind = 'loan_in' AND t.repayment_id IS NULL ORDER BY t.rowid`
  );
  for (const bucket of Object.values(groupBy(rows, (row) => row.key))) {
    for (const group of splitByLoan(bucket)) {
      for (const ids of chunk(group.map((row) => row.id), 500)) {
        await database.runAsync(
          `UPDATE account_transactions SET repayment_id = ?
           WHERE id IN (${ids.map(() => "?").join(", ")}) AND repayment_id IS NULL`,
          [`repayment-${group[0].id}`, ...ids]
        );
      }
    }
  }
}

function splitByLoan<T extends { loanId: string | null }>(rows: T[]): T[][] {
  const groups: T[][] = [];
  for (const row of rows) {
    const current = groups.at(-1);
    if (current && !current.some((r) => r.loanId === row.loanId)) {
      current.push(row);
    } else {
      groups.push([row]);
    }
  }
  return groups;
}
