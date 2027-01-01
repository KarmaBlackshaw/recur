import assert from "node:assert/strict";
import "./shims/register.mjs";
import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";

const scratchRoot = path.join(import.meta.dirname, "..", ".scratch");
fs.mkdirSync(scratchRoot, { recursive: true });
const directory = fs.mkdtempSync(path.join(scratchRoot, "backup-restore-check-"));

function cleanUp() {
  fs.rmSync(directory, { recursive: true, force: true });
  if (fs.readdirSync(scratchRoot).length === 0) {
    fs.rmdirSync(scratchRoot);
  }
}

process.on("unhandledRejection", (error) => {
  console.error(error);
  cleanUp();
  process.exit(1);
});

const { configureSqlite, failNext } = await import("./shims/expo-sqlite.mjs");
const { files, writes, cacheDirectory } = await import("./shims/expo-file-system.mjs");
const { setPickedDocument } = await import("./shims/systemScreens.mjs");
const { BACKUP_PREFERENCE_KEYS, BACKUP_VERSION, DAMAGED_BACKUP, NEWER_BACKUP, NOT_A_BACKUP } = await import("../constants/backup.ts");
const { parseBackup } = await import("../utils/backup/parseBackup.ts");
const { planBillMonthRestore } = await import("../utils/backup/planBillMonthRestore.ts");
const { selectLogosToRestore } = await import("../utils/backup/selectLogosToRestore.ts");
const { applyRestoredLogos } = await import("../utils/backup/applyRestoredLogos.ts");
const { buildReversal } = await import("../utils/reversals/buildReversal.ts");
const { accountBalances } = await import("../utils/accounts/accountBalances.ts");

const CREATED = "2026-01-01T00:00:00.000Z";
// Not a preset category: importing an expense that is already here still bumps its category's recency
// (db/expenses.ts insertWithId → touchCategory), which would show up in the before/after dumps.
const CATEGORY = "Bills";

function expenseRow(id, overrides = {}) {
  return {
    id,
    name: id,
    category: CATEGORY,
    amount: 1000,
    dueDay: 15,
    recurrence: "monthly",
    status: "unpaid",
    isVariable: false,
    createdAt: CREATED,
    reminderDaysBefore: null,
    paidDate: null,
    startYear: 2026,
    startMonth: 0,
    endYear: null,
    endMonth: null,
    accountId: null,
    installmentMonths: null,
    installmentTotal: null,
    ...overrides,
  };
}

function accountRow(id, overrides = {}) {
  return {
    id,
    name: id,
    type: "debit",
    sortOrder: 0,
    interestRate: null,
    interestPeriod: null,
    taxRate: null,
    interestAccruedThrough: null,
    creditLimit: null,
    statementDay: null,
    dueDay: null,
    reminderDaysBefore: null,
    color: null,
    icon: null,
    logoUri: null,
    bank: null,
    archivedAt: null,
    createdAt: CREATED,
    ...overrides,
  };
}

function txnRow(id, accountId, amount, overrides = {}) {
  return {
    id,
    accountId,
    amount,
    kind: "payment",
    expenseId: null,
    cycleYear: null,
    cycleMonth: null,
    transferId: null,
    note: null,
    category: null,
    loanId: null,
    reversesId: null,
    repaymentId: null,
    isStatementAware: false,
    createdAt: "2026-05-10T08:00:00.000Z",
    ...overrides,
  };
}

function reversalRow(id, original, now) {
  return { id, ...buildReversal(original, now) };
}

function monthRow(expenseId, year, month, overrides = {}) {
  return { expenseId, year, month, status: "paid", amount: null, paidAt: null, ...overrides };
}

function v12(overrides = {}) {
  return {
    version: 12,
    exportedAt: "2026-06-01T00:00:00.000Z",
    expenses: [],
    categories: [],
    incomeCategories: [],
    accounts: [],
    transactions: [],
    months: [],
    cardBills: [],
    loans: [],
    transferTemplates: [],
    preferences: {},
    logos: [],
    loanPhotos: [],
    ...overrides,
  };
}

function summaryOf({ added = {}, alreadyHere = 0, unlinked = 0 } = {}) {
  return {
    added: {
      expenses: 0,
      accounts: 0,
      loans: 0,
      transactions: 0,
      categories: 0,
      months: 0,
      cardBills: 0,
      transferTemplates: 0,
      preferences: 0,
      ...added,
    },
    alreadyHere,
    unlinked,
  };
}

const parseText = (backup) => parseBackup(JSON.stringify(backup));

// Imports a backup text into a brand-new database: a worker thread gets its own module graph, so its getDB opens a
// new file in workerData.directory instead of reusing this script's cached connection. Posts the summary, every
// table, the accounts / transactions / card bills as the app reads them, and the files the import left on the
// worker's in-memory file system.
const FRESH_IMPORT_WORKER = `
const { parentPort, workerData } = require("node:worker_threads");
const { root, directory, text } = workerData;
const load = (file) => import(new URL(file, root).href);
(async () => {
  await load("scripts/shims/register.mjs");
  const { configureSqlite } = await load("scripts/shims/expo-sqlite.mjs");
  const { files, cacheDirectory } = await load("scripts/shims/expo-file-system.mjs");
  const { setPickedDocument } = await load("scripts/shims/systemScreens.mjs");
  configureSqlite({ directory });
  const { getDB } = await load("db/schema.ts");
  const { importBackup } = await load("utils/backup.ts");
  const { getAll: getAllAccounts } = await load("db/accounts.ts");
  const { getAll: getAllTransactions } = await load("db/accountTransactions.ts");
  const { getAll: getAllCardBills } = await load("db/cardBills.ts");
  const backupPath = cacheDirectory + "fresh-import.json";
  files.set(backupPath, text);
  setPickedDocument(backupPath);
  const summary = await importBackup();
  const db = await getDB();
  const tables = {};
  const names = await db.getAllAsync("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
  for (const { name } of names) {
    tables[name] = await db.getAllAsync('SELECT * FROM "' + name + '" ORDER BY rowid');
  }
  const domain = {
    accounts: await getAllAccounts(),
    transactions: await getAllTransactions(),
    billOverrides: await getAllCardBills(),
  };
  parentPort.postMessage({ summary, tables, domain, files: Object.fromEntries(files) });
})();
`;

function importIntoFreshDatabase(text, freshDirectory) {
  fs.mkdirSync(freshDirectory);
  const worker = new Worker(FRESH_IMPORT_WORKER, {
    eval: true,
    workerData: { root: new URL("../", import.meta.url).href, directory: freshDirectory, text },
  });
  return new Promise((resolve, reject) => {
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", (code) => reject(new Error(`The fresh-import worker exited (${code}) without a result`)));
  });
}

// Each account's balance: the sum of its account_transactions rows.
function balancesOf(tables) {
  const balances = {};
  for (const row of tables.account_transactions) {
    balances[row.account_id] = (balances[row.account_id] ?? 0) + row.amount;
  }
  return balances;
}

try {
  // ---- Part 1: parseBackup (pure) ----
  {
    const v1 = {
      version: 1,
      exportedAt: "2024-01-01T00:00:00.000Z",
      expenses: [
        { id: "v1-e", name: "Rent", category: "Housing", dueDay: 5, recurrence: "weekly", status: "paid", notes: null, createdAt: CREATED },
      ],
      categories: ["Housing"],
      months: [{ expenseId: "v1-e", year: 2024, month: 0, status: "paid" }],
    };
    const parsed = parseText(v1);
    const [expense] = parsed.expenses;
    assert.equal(expense.amount, null, "v1: an absent amount becomes null");
    assert.equal(expense.isVariable, false, "v1: an absent isVariable becomes false");
    assert.equal(expense.notes, undefined, "v1: notes null becomes undefined");
    assert.equal(expense.recurrence, "monthly", "v1: 'weekly' becomes 'monthly'");
    assert.deepEqual(parsed.months, [monthRow("v1-e", 2024, 0)], "v1: a months-only row gets null amount and paidAt");
    assert.deepEqual(parsed.accounts, [], "v1: a file with no accounts parses with an empty list");
    assert.deepEqual(parsed.transactions, [], "v1: no transactions → empty list");
    assert.deepEqual(parsed.logos, [], "v1: no logos → empty list");
    assert.deepEqual(parsed.preferences, {}, "v1: no preferences → empty record");
    assert.deepEqual(parsed.incomeCategories, [], "v1: no income categories → empty list");
  }

  {
    const v3 = {
      version: 3,
      exportedAt: "2024-06-01T00:00:00.000Z",
      expenses: [
        { id: "v3-e", name: "Water", category: "Utilities", amount: 300, dueDay: 10, recurrence: "monthly", status: "unpaid", isVariable: true, createdAt: CREATED },
      ],
      categories: ["Utilities"],
      months: [{ expenseId: "v3-e", year: 2024, month: 5, status: "unpaid", amount: 320 }],
    };
    const parsed = parseText(v3);
    assert.equal(parsed.expenses[0].isVariable, true, "v3: isVariable kept");
    assert.equal(parsed.expenses[0].startYear, null, "v3: an absent startYear becomes null");
    assert.deepEqual(parsed.months, [monthRow("v3-e", 2024, 5, { status: "unpaid", amount: 320 })], "v3: month amount kept");
  }

  {
    const parsed = parseText({
      version: 3,
      exportedAt: "2024-06-01T00:00:00.000Z",
      expenses: [],
      categories: [],
      accounts: [{ id: "v3-a", name: "BPI", type: "credit", createdAt: CREATED }],
      transactions: [{ id: "v3-t", accountId: "v3-a", kind: "income", amount: 10, createdAt: CREATED }],
    });
    assert.equal(parsed.transactions[0].isStatementAware, false, "v3: an absent isStatementAware becomes false");
  }

  {
    const parsed = parseText(
      v12({
        version: 11,
        accounts: [{ id: "v11-a", name: "BPI", type: "debit", icon: "not-an-icon", createdAt: CREATED }],
        transactions: [{ id: "v11-t", accountId: "v11-a", kind: "income", amount: 10, createdAt: CREATED }],
        loans: [{ id: "v11-l", borrower: "Ana", principal: 100, accountId: null, lentAt: CREATED, interest: { type: "none" }, createdAt: CREATED }],
      })
    );
    assert.equal(parsed.accounts[0].sortOrder, 0, "v11: an absent account sortOrder becomes 0");
    assert.equal(parsed.accounts[0].icon, null, "v11: an unknown account icon becomes null");
    assert.equal(parsed.transactions[0].reversesId, null, "v11: an absent reversesId becomes null");
    assert.equal(parsed.transactions[0].repaymentId, null, "v11: an absent repaymentId becomes null");
    assert.deepEqual(parsed.loans[0].photos, [], "v11: absent loan photos become []");
    assert.equal(parsed.transactions[0].isStatementAware, false, "v11: an absent isStatementAware becomes false");
  }

  // A5: a backup from before installments (v12 and earlier) has no plan keys; it imports with no plan and keeps its end.
  {
    const legacy = { id: "v12-e", name: "Gym", category: "Health", amount: 900, dueDay: 3, recurrence: "monthly", status: "unpaid", createdAt: CREATED, startYear: 2026, startMonth: 0, endYear: 2026, endMonth: 8 };
    for (const version of [12, 11, 3]) {
      const parsed = parseText(v12({ version, expenses: [legacy], categories: ["Health"] }));
      assert.deepEqual(
        parsed.expenses.map((e) => [e.installmentMonths, e.installmentTotal, e.endYear, e.endMonth]),
        [[null, null, 2026, 8]],
        `v${version}: an expense with no installment keys parses with null installmentMonths and installmentTotal and keeps its end`
      );
    }
  }

  // Full-row round-trip: every optional field non-null, so a parser that drops or mis-maps one fails here.
  {
    const expense = expenseRow("rt-e", {
      amount: 1234.5,
      isVariable: true,
      notes: "paid at the counter",
      reminderDaysBefore: 3,
      paidDate: "2026-02-03T00:00:00.000Z",
      startYear: 2025,
      startMonth: 11,
      endYear: 2027,
      endMonth: 5,
      accountId: "rt-a",
      installmentMonths: 12,
      installmentTotal: 14814,
    });
    const account = accountRow("rt-a", {
      type: "credit",
      sortOrder: 4,
      interestRate: 4.5,
      interestPeriod: "monthly",
      taxRate: 20,
      interestAccruedThrough: "2026-05-31",
      creditLimit: 50000,
      statementDay: 20,
      dueDay: 5,
      reminderDaysBefore: 2,
      color: "#1f6feb",
      icon: "card-outline",
      logoUri: "rt-logo.png",
      bank: "bpi",
      archivedAt: "2026-06-01T00:00:00.000Z",
    });
    const reversal = txnRow("rt-r", "rt-a", 250, {
      kind: "reversal",
      expenseId: "rt-e",
      cycleYear: 2026,
      cycleMonth: 4,
      transferId: "rt-tr",
      note: "undo",
      category: "Food",
      loanId: "rt-l",
      reversesId: "rt-p",
      repaymentId: "rt-rp",
      isStatementAware: true,
    });
    const loan = {
      id: "rt-l",
      borrower: "Ben",
      principal: 5000,
      accountId: "rt-a",
      lentAt: "2026-03-01T00:00:00.000Z",
      interest: { type: "fixed", amount: 250 },
      note: "for tuition",
      createdAt: CREATED,
      revertedAt: "2026-04-01T00:00:00.000Z",
      photos: ["rt-photo.jpg"],
    };
    const month = monthRow("rt-e", 2026, 4, { amount: 1234.5, paidAt: "2026-04-28T10:00:00.000Z" });
    const cardBill = { accountId: "rt-a", year: 2026, month: 4, amount: 3210 };
    const template = {
      id: "rt-tt",
      name: "Pay card",
      fromId: "rt-a",
      toId: "cash",
      amount: 1000,
      fee: 15,
      income: 5,
      incomeAccountId: "rt-a",
      note: "monthly",
      createdAt: CREATED,
    };
    const logo = { accountId: "rt-a", filename: "rt-logo.png", data: "aGVsbG8=" };
    const loanPhoto = { loanId: "rt-l", filename: "rt-photo.jpg", data: "d29ybGQ=" };
    const parsed = parseText(
      v12({
        expenses: [expense],
        categories: ["Bills"],
        incomeCategories: ["Salary"],
        accounts: [account],
        transactions: [reversal],
        months: [month],
        cardBills: [cardBill],
        loans: [loan],
        transferTemplates: [template],
        preferences: { user_name: "Ana" },
        logos: [logo],
        loanPhotos: [loanPhoto],
      })
    );
    assert.deepStrictEqual(parsed.expenses[0], expense, "round-trip: expense");
    assert.deepStrictEqual(parsed.accounts[0], account, "round-trip: account");
    assert.deepStrictEqual(parsed.transactions[0], reversal, "round-trip: reversal transaction");
    assert.deepStrictEqual(parsed.loans[0], loan, "round-trip: fixed-interest loan with photos");
    assert.deepStrictEqual(parsed.months[0], month, "round-trip: month");
    assert.deepStrictEqual(parsed.cardBills[0], cardBill, "round-trip: card bill");
    assert.deepStrictEqual(parsed.transferTemplates[0], template, "round-trip: transfer template");
    assert.deepStrictEqual(parsed.logos[0], logo, "round-trip: logo");
    assert.deepStrictEqual(parsed.loanPhotos[0], loanPhoto, "round-trip: loan photo");
    assert.deepStrictEqual(parsed.categories, ["Bills"], "round-trip: categories");
    assert.deepStrictEqual(parsed.incomeCategories, ["Salary"], "round-trip: income categories");
    assert.deepStrictEqual(parsed.preferences, { user_name: "Ana" }, "round-trip: preferences");
  }

  {
    const withExpense = (overrides) => v12({ expenses: [expenseRow("bad-e", overrides)] });
    const withMonth = (overrides) => v12({ months: [monthRow("bad-e", 2026, 0, overrides)] });
    const withTxn = (overrides) => v12({ transactions: [txnRow("bad-t", "bad-a", -10, overrides)] });
    const damaged = [
      ["expense dueDay 0", withExpense({ dueDay: 0 })],
      ["expense dueDay 32", withExpense({ dueDay: 32 })],
      ["expense dueDay 'x'", withExpense({ dueDay: "x" })],
      ["expense amount '5'", withExpense({ amount: "5" })],
      ["expense status 'foo'", withExpense({ status: "foo" })],
      ["month 12", withMonth({ month: 12 })],
      ["month year 2026.5", withMonth({ year: 2026.5 })],
      // JSON has no NaN: JSON.stringify writes it as null, which a required amount rejects.
      ["transaction amount NaN", withTxn({ amount: NaN })],
      ["unknown transaction kind", withTxn({ kind: "gift" })],
      ["reversal without reversesId", withTxn({ kind: "reversal" })],
      ["payment with a reversesId", withTxn({ reversesId: "bad-x" })],
      ["transaction isStatementAware 'true'", withTxn({ isStatementAware: "true" })],
      ["transaction isStatementAware 1", withTxn({ isStatementAware: 1 })],
      ["transaction isStatementAware 0", withTxn({ isStatementAware: 0 })],
      ["transaction isStatementAware {}", withTxn({ isStatementAware: {} })],
      ["unknown account type", v12({ accounts: [accountRow("bad-a", { type: "savings" })] })],
      ["non-string category", v12({ categories: ["Food", 7] })],
      ["missing expenses array", { version: 11, exportedAt: CREATED, categories: [] }],
    ];
    for (const [label, file] of damaged) {
      assert.throws(() => parseText(file), { message: DAMAGED_BACKUP }, `DAMAGED_BACKUP: ${label}`);
    }
    // A non-finite number can only arrive as raw JSON text.
    const infinite = JSON.stringify(withExpense({})).replace('"amount":1000', '"amount":1e999');
    assert.throws(() => parseBackup(infinite), { message: DAMAGED_BACKUP }, "DAMAGED_BACKUP: expense amount Infinity");

    for (const [label, text] of [
      ["bad JSON", "{ not json"],
      ["version 0", JSON.stringify({ ...v12(), version: 0 })],
      ["an array", "[]"],
      ["a number", "42"],
    ]) {
      assert.throws(() => parseBackup(text), { message: NOT_A_BACKUP }, `NOT_A_BACKUP: ${label}`);
    }
    assert.throws(
      () => parseText({ ...v12(), version: BACKUP_VERSION + 1 }),
      { message: NEWER_BACKUP },
      "NEWER_BACKUP: a version above BACKUP_VERSION"
    );
  }

  // ---- Part 2: planBillMonthRestore (pure) ----
  {
    const plan = ({ transactions = [], months = [], localMonthKeys = [], localPaymentKeys = [], localExpenseIds = [] }) =>
      planBillMonthRestore({
        transactions,
        months,
        localMonthKeys: new Set(localMonthKeys),
        localPaymentKeys: new Set(localPaymentKeys),
        localExpenseIds: new Set(localExpenseIds),
      });
    const ids = (rows) => rows.map((row) => row.id);
    const monthIds = (rows) => rows.map((m) => `${m.expenseId}|${m.year}|${m.month}`);
    const pay = (id, expenseId, amount, cycle = [2026, 4]) =>
      txnRow(id, "acc", amount, { expenseId, cycleYear: cycle?.[0] ?? null, cycleMonth: cycle?.[1] ?? null });
    const partA = pay("pa", "e1", -400);
    const partB = pay("pb", "e1", -600);
    const e1May = monthRow("e1", 2026, 4, { amount: 1000 });

    {
      const kept = plan({ transactions: [partA, partB], months: [e1May] });
      assert.deepEqual(ids(kept.transactions), ["pa", "pb"], "part payments: both offered when the device holds nothing");
      assert.deepEqual(kept.skippedTransactions, [], "part payments: none skipped");
      const skipped = plan({ transactions: [partA, partB], months: [e1May], localMonthKeys: ["e1|2026|4"] });
      assert.deepEqual(ids(skipped.skippedTransactions), ["pa", "pb"], "part payments: both skipped by a local month key");
      assert.deepEqual(skipped.transactions, [], "part payments: never split");
    }

    {
      const result = plan({ transactions: [partA], months: [e1May], localMonthKeys: ["e1|2026|4"] });
      assert.deepEqual(ids(result.skippedTransactions), ["pa"], "local month key: the payment is skipped");
      assert.deepEqual(monthIds(result.skippedMonths), ["e1|2026|4"], "local month key: the month is skipped");
      assert.deepEqual(result.months, [], "local month key: no month offered");
    }

    {
      const result = plan({ transactions: [partA], localPaymentKeys: ["e1|2026|4"] });
      assert.deepEqual(ids(result.skippedTransactions), ["pa"], "local payment key: the payment is skipped");
    }

    {
      // Paid in April for the May cycle: the plan keys on the cycle, never on when it was paid.
      const advance = pay("adv", "e1", -1000);
      advance.createdAt = "2026-04-28T09:00:00.000Z";
      const april = plan({ transactions: [advance], months: [e1May], localMonthKeys: ["e1|2026|3"] });
      assert.deepEqual(ids(april.transactions), ["adv"], "two axes: a local April row doesn't hold a May-cycle payment made in April");
      const may = plan({ transactions: [advance], months: [e1May], localMonthKeys: ["e1|2026|4"] });
      assert.deepEqual(ids(may.skippedTransactions), ["adv"], "two axes: the local May row holds it");
    }

    {
      const unlinkedPayment = txnRow("n1", "acc", -50);
      const result = plan({ transactions: [unlinkedPayment], localPaymentKeys: ["null|-1|-1"], localExpenseIds: ["e1"] });
      assert.deepEqual(ids(result.transactions), ["n1"], "null expenseId: never skipped, even with a null|-1|-1 key");
    }

    {
      const oneOff = pay("o1", "one", -300, null);
      const result = plan({ transactions: [oneOff], localPaymentKeys: ["one|-1|-1"] });
      assert.deepEqual(ids(result.skippedTransactions), ["o1"], "one-off: held through the local payment key one|-1|-1");
    }

    {
      const income = txnRow("i1", "acc", 500, { kind: "income", expenseId: "e1", cycleYear: 2026, cycleMonth: 4 });
      const transfer = txnRow("tf", "acc", -200, { kind: "transfer", expenseId: "e1", cycleYear: 2026, cycleMonth: 4 });
      const result = plan({
        transactions: [income, transfer],
        localMonthKeys: ["e1|2026|4"],
        localPaymentKeys: ["e1|2026|4"],
        localExpenseIds: ["e1"],
      });
      assert.deepEqual(ids(result.transactions), ["i1", "tf"], "non-payment kinds: never skipped");
    }

    {
      const reversal = reversalRow("ra", partA, "2026-05-11T08:00:00.000Z");
      const result = plan({ transactions: [partA, reversal], months: [e1May], localMonthKeys: ["e1|2026|4"] });
      assert.deepEqual(ids(result.transactions), ["ra"], "reversals: never skipped (the caller drops it without its original)");
    }

    {
      const other = pay("x1", "e2", -10);
      const income = txnRow("i2", "acc", 5, { kind: "income" });
      const result = plan({
        transactions: [other, partB, income, partA],
        months: [monthRow("e2", 2026, 4), e1May],
      });
      assert.deepEqual(ids(result.transactions), ["x1", "pb", "i2", "pa"], "order: backup order kept");
      assert.deepEqual(monthIds(result.months), ["e2|2026|4", "e1|2026|4"], "order: month order kept");
    }

    {
      const transactions = [partA, partB, pay("o2", "one", -1, null)];
      const months = [e1May];
      const localMonthKeys = new Set(["e1|2026|4"]);
      const localPaymentKeys = new Set(["one|-1|-1"]);
      const localExpenseIds = new Set(["e1", "one"]);
      const snapshot = structuredClone({ transactions, months, localMonthKeys, localPaymentKeys, localExpenseIds });
      planBillMonthRestore({ transactions, months, localMonthKeys, localPaymentKeys, localExpenseIds });
      assert.deepEqual(
        { transactions, months, localMonthKeys, localPaymentKeys, localExpenseIds },
        snapshot,
        "inputs: none of the five is mutated"
      );
    }

    // r2 ownership cases, each with localExpenseIds supplied.
    {
      const result = plan({ transactions: [partA], months: [e1May], localPaymentKeys: ["e1|2026|4"], localExpenseIds: ["e1"] });
      assert.deepEqual(monthIds(result.months), ["e1|2026|4"], "r2: a month held only by a local payment key is offered");
      assert.deepEqual(ids(result.skippedTransactions), ["pa"], "r2: its payment is skipped");
    }

    {
      const oneOff = pay("o3", "one", -300, null);
      const local = plan({ transactions: [oneOff], localExpenseIds: ["one"] });
      assert.deepEqual(ids(local.skippedTransactions), ["o3"], "r2: a one-off payment of a local expense is skipped");
      const notLocal = plan({ transactions: [oneOff], localExpenseIds: ["e1"] });
      assert.deepEqual(ids(notLocal.transactions), ["o3"], "r2: the same payment of an expense not here is offered");
    }

    {
      const orphan = plan({ transactions: [partA], localExpenseIds: ["e1"] });
      assert.deepEqual(ids(orphan.skippedTransactions), ["pa"], "r2: a local expense's payment with no backup month row is skipped");
      const withMonth = plan({ transactions: [partA], months: [e1May], localExpenseIds: ["e1"] });
      assert.deepEqual(ids(withMonth.transactions), ["pa"], "r2: with its backup month row the payment is offered");
      assert.deepEqual(monthIds(withMonth.months), ["e1|2026|4"], "r2: and the month is offered");
    }

    {
      const together = plan({ transactions: [partA, partB], months: [e1May], localExpenseIds: ["e1"] });
      assert.deepEqual(ids(together.transactions), ["pa", "pb"], "r2: a local expense's part payments with their month row are offered together");
      const apart = plan({ transactions: [partA, partB], localExpenseIds: ["e1"] });
      assert.deepEqual(ids(apart.skippedTransactions), ["pa", "pb"], "r2: without the month row they are skipped together");
      assert.deepEqual(apart.transactions, [], "r2: never split");
    }

    {
      const empty = plan({});
      assert.deepEqual(empty, { transactions: [], months: [], skippedTransactions: [], skippedMonths: [] }, "empty inputs");
    }
  }

  // ---- Part 3: logo helpers (pure) ----
  {
    const existing = accountRow("lg-old", { logoUri: "old.png" });
    const fresh = accountRow("lg-new", { logoUri: "new.png" });
    const bare = accountRow("lg-bare", { logoUri: "bare.png" });
    const noLogo = accountRow("lg-none");
    const existingIds = new Set(["lg-old"]);
    const logo = (accountId, filename, data = "aGVsbG8=") => ({ accountId, filename, data });

    const picked = selectLogosToRestore(
      [existing, fresh, bare, noLogo],
      [logo("lg-old", "old.png"), logo("lg-new", "new.png", "Zmlyc3Q="), logo("lg-new", "dup.png", "c2Vjb25k"), logo("lg-none", "x.png")],
      existingIds
    );
    assert.deepEqual(picked, [logo("lg-new", "new.png", "Zmlyc3Q=")], "select: only a new account with a logoUri and an entry; the first duplicate wins");
    assert.deepEqual(selectLogosToRestore([], [], new Set()), [], "select: empty lists accepted");
    assert.deepEqual(selectLogosToRestore([fresh], [], new Set()), [], "select: a backup with no logos picks nothing");

    const applied = applyRestoredLogos([existing, fresh, bare], existingIds, new Map([["lg-new", "restored.png"]]));
    assert.equal(applied[0], existing, "apply: an existing account is the same object");
    assert.equal(applied[1].logoUri, "restored.png", "apply: a new account takes its restored file name");
    assert.equal(applied[2].logoUri, null, "apply: a new account with no logo entry gets null");
    assert.equal(bare.logoUri, "bare.png", "apply: the input row is not mutated");
    assert.equal(applyRestoredLogos([fresh], new Set(), new Map())[0].logoUri, null, "apply: no logos in the backup → null");
    assert.deepEqual(applyRestoredLogos([], new Set(), new Map()), [], "apply: empty lists accepted");
  }

  // ---- E2E: the real importBackup on one SQLite file through the shims ----
  configureSqlite({ directory });
  const { getDB } = await import("../db/schema.ts");
  const { exportBackup, importBackup } = await import("../utils/backup.ts");
  const { insertWithId: insertExpense, getAll: getAllExpenses, newExpense } = await import("../db/expenses.ts");
  const { insertExpense: writeExpense, setMonthState, removeExpense } = await import("../db/expenseWrites.ts");
  const { insert: addAccount, insertWithId: insertAccount, getAll: getAllAccounts } = await import("../db/accounts.ts");
  const {
    emptyTxnFields,
    insert: addTransaction,
    insertWithId: insertTransaction,
    getAll: getAllTransactions,
  } = await import("../db/accountTransactions.ts");
  const { setMonth, upsertMonthlyAmount, getAll: getAllMonths } = await import("../db/expenseMonths.ts");
  const { insertCategory, getAll: getAllCategories } = await import("../db/categories.ts");
  const { setAmount: setCardBillAmount, getAll: getAllCardBills } = await import("../db/cardBills.ts");
  const { insert: addLoan, setPhotos: setLoanPhotos, getAll: getAllLoans } = await import("../db/loans.ts");
  const { insert: addTransferTemplate, getAll: getAllTransferTemplates } = await import("../db/transferTemplates.ts");
  const { getPreference, setPreference } = await import("../db/preferences.ts");
  const { LOGO_DIR } = await import("../utils/accountLogo/logoDir.ts");
  const { resolveAccountLogo } = await import("../utils/accountLogo/resolveAccountLogo.ts");
  const { resolveLoanPhoto } = await import("../utils/loanPhotos/resolveLoanPhoto.ts");
  const db = await getDB();

  let importCount = 0;
  const runImport = async (backup) => {
    importCount += 1;
    const filePath = `${cacheDirectory}backup-restore-check-${importCount}.json`;
    files.set(filePath, JSON.stringify(backup));
    setPickedDocument(filePath);
    return importBackup();
  };

  // FRESH_IMPORT_WORKER reads its tables with the same two queries.
  const readTables = async () => {
    const tables = await db.getAllAsync(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    );
    const dump = {};
    for (const { name } of tables) {
      dump[name] = await db.getAllAsync(`SELECT * FROM "${name}" ORDER BY rowid`);
    }
    return dump;
  };

  const dumpTables = async () => JSON.stringify(await readTables());

  const balance = async (accountId) =>
    (await db.getFirstAsync("SELECT IFNULL(SUM(amount), 0) AS total FROM account_transactions WHERE account_id = ?", [accountId])).total;

  const monthInDb = (expenseId, year, month) =>
    db.getFirstAsync("SELECT * FROM expense_months WHERE expense_id = ? AND year = ? AND month = ?", [expenseId, year, month]);

  const transactionIds = async (prefix) =>
    (await db.getAllAsync("SELECT id FROM account_transactions WHERE id LIKE ? ORDER BY id", [`${prefix}%`])).map((r) => r.id);

  const seedAccount = async (id) => {
    const account = accountRow(id);
    await insertAccount(account);
    await insertTransaction(txnRow(`${id}-open`, id, 5000, { kind: "adjust", createdAt: CREATED }));
    return account;
  };

  // Imports a backup whose bill-month the device already holds: nothing may change.
  const assertHeld = async (label, { backup, accountId, month, expectedSummary }) => {
    const before = await dumpTables();
    const balanceBefore = await balance(accountId);
    const monthBefore = month ? await monthInDb(...month) : null;
    const summary = await runImport(backup);
    if (month) {
      assert.deepEqual(await monthInDb(...month), monthBefore, `${label}: the local month row is unchanged`);
    }
    assert.equal(await balance(accountId), balanceBefore, `${label}: the balance is unchanged`);
    assert.equal(await dumpTables(), before, `${label}: no backup row was added (every table identical)`);
    assert.deepEqual(summary, expectedSummary, `${label}: the skips are counted in alreadyHere`);
  };

  // ---- Part 7: the app's own export → strict parse → import into a fresh database ----
  // Runs before Part 4, while this database holds only what the app seeds on first open: everything below is written
  // through the app's db/* functions, so the export is what a real device would produce.
  {
    const LOGO_DATA = "bG9nbw==";
    const PHOTOS = { "rt-receipt.jpg": "cmVjZWlwdA==", "rt-id.jpg": "aWQ=" };
    const accountInput = {
      interestRate: null,
      interestPeriod: null,
      taxRate: null,
      creditLimit: null,
      statementDay: null,
      dueDay: null,
      reminderDaysBefore: null,
      color: null,
      icon: null,
      logoUri: null,
      bank: null,
    };
    const { account: bank } = await addAccount({
      ...accountInput,
      name: "Payroll",
      type: "debit",
      interestRate: 0.0625,
      interestPeriod: "monthly",
      taxRate: 20,
      color: "#B11116",
      logoUri: "rt-logo.png",
      bank: "bpi",
    });
    files.set(resolveAccountLogo(bank.logoUri), LOGO_DATA);
    const { account: card } = await addAccount({
      ...accountInput,
      name: "Visa",
      type: "credit",
      creditLimit: 50000,
      statementDay: 5,
      dueDay: 25,
      reminderDaysBefore: 3,
      icon: "card-outline",
    });
    // Bills only count from the card's creation month, so date the card before the statements below.
    await db.runAsync("UPDATE accounts SET created_at = ? WHERE id = ?", [CREATED, card.id]);
    await addTransaction({ ...emptyTxnFields(), accountId: bank.id, kind: "income", amount: 30000, category: "Side gigs", createdAt: "2026-05-01T08:00:00.000Z" });
    // Dated inside the typed June statement's own cycle (May 6 – Jun 5), so the flag moves the card's balance.
    await addTransaction({
      ...emptyTxnFields(),
      accountId: card.id,
      kind: "adjust",
      amount: 500,
      isStatementAware: true,
      createdAt: "2026-05-18T10:00:00.000Z",
    });
    await insertCategory("Round trip bills");
    await insertCategory("Side gigs", "income");

    const expenseInput = {
      category: "Round trip bills",
      dueDay: 12,
      recurrence: "monthly",
      status: "unpaid",
      isVariable: false,
      reminderDaysBefore: null,
      paidDate: null,
      startYear: 2026,
      startMonth: 0,
      endYear: null,
      endMonth: null,
    };
    const paymentOf = (expense, accountId, amount, cycleYear, cycleMonth, createdAt) => ({
      ...emptyTxnFields(),
      accountId,
      kind: "payment",
      amount: -amount,
      expenseId: expense.id,
      cycleYear,
      cycleMonth,
      note: expense.name,
      createdAt,
    });

    const fixed = newExpense({ ...expenseInput, name: "Internet", amount: 1699, notes: "fibre", reminderDaysBefore: 2, accountId: bank.id });
    await writeExpense(fixed);
    await setMonthState(
      { expenseId: fixed.id, year: 2026, month: 4, status: "paid", amount: 1699, paidAt: "2026-05-12T09:00:00.000Z" },
      { payments: { expenseId: fixed.id, cycleYear: 2026, cycleMonth: 4, rows: [paymentOf(fixed, bank.id, 1699, 2026, 4, "2026-05-12T09:00:00.000Z")] } }
    );

    const variable = newExpense({ ...expenseInput, name: "Electricity", amount: null, isVariable: true, accountId: card.id });
    await writeExpense(variable, { monthAmount: { year: 2026, month: 4, amount: 2400 } });
    const partMonth = { expenseId: variable.id, year: 2026, month: 4, status: "unpaid", amount: 2400, paidAt: null };
    const parts = await setMonthState(partMonth, {
      payments: {
        expenseId: variable.id,
        cycleYear: 2026,
        cycleMonth: 4,
        rows: [
          paymentOf(variable, card.id, 1000, 2026, 4, "2026-05-14T09:00:00.000Z"),
          paymentOf(variable, bank.id, 600, 2026, 4, "2026-05-15T09:00:00.000Z"),
        ],
      },
    });
    await setMonthState(partMonth, { reversals: [buildReversal(parts[1], "2026-05-16T09:00:00.000Z")] });

    const oneOff = newExpense({
      ...expenseInput,
      name: "Shoes",
      amount: 3500,
      recurrence: "one-off",
      paidDate: "2026-05-03T15:00:00.000Z",
      accountId: card.id,
    });
    await writeExpense(oneOff, {
      ledger: { payments: { expenseId: oneOff.id, cycleYear: null, cycleMonth: null, rows: [paymentOf(oneOff, card.id, 3500, null, null, oneOff.paidDate)] } },
    });

    await setCardBillAmount(card.id, 2026, 4, 4500.5);
    await setCardBillAmount(card.id, 2026, 5, 3000);
    // An installment plan paid off early: bought for 12 months and 50,000, its end capped at May 2026 (an explicit end is kept).
    const plan = newExpense({
      ...expenseInput,
      name: "Laptop",
      amount: 4166.66,
      dueDay: 25,
      notes: "plan",
      accountId: card.id,
      installmentMonths: 12,
      installmentTotal: 50000,
      endYear: 2026,
      endMonth: 4,
    });
    await writeExpense(plan);
    const loan = await addLoan({
      borrower: "Carla",
      principal: 2000,
      accountId: bank.id,
      lentAt: "2026-05-02T00:00:00.000Z",
      interest: { type: "percent_once", rate: 5 },
      note: "until payday",
    });
    for (const [filename, data] of Object.entries(PHOTOS)) {
      files.set(resolveLoanPhoto(filename), data);
    }
    await setLoanPhotos(loan.id, Object.keys(PHOTOS));
    await addTransferTemplate({ name: "Pay the card", fromId: bank.id, toId: card.id, amount: 5000, fee: 15, income: 0, incomeAccountId: null, note: null });
    await setPreference("user_name", "Ana");
    await setPreference("reminderTime", "08:30");

    const writesBeforeExport = writes.length;
    await exportBackup();
    const exported = writes.slice(writesBeforeExport);
    assert.equal(exported.length, 1, "round trip: exportBackup wrote one file");
    assert.match(exported[0], /^.+\/cache\/recur-backup-\d{4}-\d{2}-\d{2}\.json$/, "round trip: the backup file is in the cache folder");
    const text = files.get(exported[0]);
    assert.equal(JSON.parse(text).version, BACKUP_VERSION, "round trip: the export is stamped with the current backup version");
    assert.equal(JSON.parse(text).version, 13, "round trip: the current backup version is 13");

    let parsed;
    assert.doesNotThrow(() => {
      parsed = parseBackup(text);
    }, "round trip: the strict parser accepts the app's own export");
    const held = {
      expenses: await getAllExpenses(),
      categories: await getAllCategories(),
      incomeCategories: await getAllCategories("income"),
      accounts: await getAllAccounts(),
      transactions: await getAllTransactions(),
      months: await getAllMonths(),
      cardBills: await getAllCardBills(),
      loans: await getAllLoans(),
      transferTemplates: await getAllTransferTemplates(),
    };
    assert.deepEqual(
      held.transactions.map((t) => t.kind).sort(),
      ["adjust", "income", "loan_out", "payment", "payment", "payment", "payment", "reversal"],
      "round trip: the source holds every kind of row seeded above"
    );
    for (const [key, rows] of Object.entries(held)) {
      assert.deepEqual(parsed[key], rows, `round trip: the parsed ${key} equal the database's rows`);
    }
    // A5: the installment columns and the capped end survive the real export → strict parser exactly.
    const planFields = (row) => [row.installmentMonths, row.installmentTotal, row.endYear, row.endMonth];
    const CAPPED_PLAN = [12, 50000, 2026, 4];
    assert.deepEqual(planFields(held.expenses.find((e) => e.id === plan.id)), CAPPED_PLAN, "round trip: the seeded plan is stored capped at May 2026 of 12 months");
    assert.deepEqual(planFields(JSON.parse(text).expenses.find((e) => e.id === plan.id)), CAPPED_PLAN, "round trip: the export file carries installmentMonths, installmentTotal and the capped end");
    assert.deepEqual(planFields(parsed.expenses.find((e) => e.id === plan.id)), CAPPED_PLAN, "round trip: the strict parser keeps installmentMonths, installmentTotal and the capped end");
    assert.deepEqual(
      parsed.expenses.filter((e) => e.id !== plan.id).map((e) => [e.installmentMonths, e.installmentTotal]),
      [[null, null], [null, null], [null, null]],
      "round trip: the other expenses carry no plan"
    );
    assert.deepEqual(
      parsed.transactions.filter((t) => t.isStatementAware).map((t) => [t.kind, t.accountId, t.amount]),
      [["adjust", card.id, 500]],
      "round trip: the parsed backup keeps isStatementAware true on the adjust row only"
    );
    assert.ok(
      parsed.transactions.filter((t) => t.kind !== "adjust").every((t) => t.isStatementAware === false),
      "round trip: every other row parses isStatementAware false"
    );
    const heldPreferences = {};
    for (const key of BACKUP_PREFERENCE_KEYS) {
      const value = await getPreference(key);
      if (value !== null) {
        heldPreferences[key] = value;
      }
    }
    assert.equal(heldPreferences.user_name, "Ana", "round trip: the seeded preference is set");
    assert.deepEqual(parsed.preferences, heldPreferences, "round trip: the parsed preferences equal the database's");
    assert.deepEqual(
      parsed.logos,
      [{ accountId: bank.id, filename: "rt-logo.png", data: LOGO_DATA }],
      "round trip: the export carries the account logo"
    );
    assert.deepEqual(
      parsed.loanPhotos,
      Object.entries(PHOTOS).map(([filename, data]) => ({ loanId: loan.id, filename, data })),
      "round trip: the export carries the loan photos"
    );

    const source = await readTables();
    const fresh = await importIntoFreshDatabase(text, path.join(directory, "fresh"));
    assert.equal(fresh.summary.unlinked, 0, "round trip: nothing in the export is unlinked");
    for (const table of ["accounts", "account_transactions", "card_bills", "categories", "expense_months", "expenses", "loans", "transfer_templates"]) {
      assert.equal(fresh.tables[table].length, source[table].length, `round trip: the fresh database has every ${table} row`);
    }
    assert.deepEqual(balancesOf(fresh.tables), balancesOf(source), "round trip: every account balance matches the source");
    const statementAware = (tables) =>
      tables.account_transactions.filter((row) => row.statement_aware === 1).map((row) => [row.kind, row.account_id, row.amount]);
    assert.deepEqual(statementAware(fresh.tables), [["adjust", card.id, 500]], "round trip: the fresh database flags only the adjust row statement_aware");
    const freshPlan = fresh.tables.expenses.find((row) => row.id === plan.id);
    assert.deepEqual(
      [freshPlan.installment_months, freshPlan.installment_total, freshPlan.end_year, freshPlan.end_month],
      CAPPED_PLAN,
      "round trip: the fresh database keeps installment_months, installment_total and the capped end"
    );
    assert.ok(
      fresh.tables.account_transactions.filter((row) => row.kind !== "adjust").every((row) => row.statement_aware === 0),
      "round trip: every other fresh row has statement_aware 0"
    );
    const derivedSource = accountBalances({ accounts: held.accounts, transactions: held.transactions, billOverrides: held.cardBills });
    assert.deepEqual(accountBalances(fresh.domain), derivedSource, "round trip: every derived (statement-aware) balance matches the source");
    assert.notDeepEqual(
      accountBalances({
        accounts: held.accounts,
        transactions: held.transactions.map((t) => ({ ...t, isStatementAware: false })),
        billOverrides: held.cardBills,
      }),
      derivedSource,
      "round trip: the flag changes the card's derived balance, so the match above can fail"
    );
    const freshBank = fresh.tables.accounts.find((a) => a.id === bank.id);
    assert.equal(fresh.files[`${LOGO_DIR}${freshBank.logo_uri}`], LOGO_DATA, "round trip: the fresh device has the logo file");
    const freshPhotos = JSON.parse(fresh.tables.loans.find((l) => l.id === loan.id).photos);
    assert.deepEqual(
      freshPhotos.map((name) => fresh.files[resolveLoanPhoto(name)]),
      Object.values(PHOTOS),
      "round trip: the fresh device has both loan photos"
    );
    const legacyText = JSON.stringify(
      v12({
        expenses: [{ id: "v12-fresh-e", name: "Gym", category: "Health", amount: 900, dueDay: 3, recurrence: "monthly", status: "unpaid", createdAt: CREATED, startYear: 2026, startMonth: 0, endYear: 2026, endMonth: 8 }],
        categories: ["Health"],
      })
    );
    const legacyFresh = await importIntoFreshDatabase(legacyText, path.join(directory, "fresh-v12"));
    assert.deepEqual(
      legacyFresh.tables.expenses.map((row) => [row.installment_months, row.installment_total, row.end_year, row.end_month]),
      [[null, null, 2026, 8]],
      "A5: a v12 backup imports into a fresh database with no plan and keeps its end"
    );
  }

  const writesBeforePart4 = writes.length;

  // ---- Part 4: Bug 3 via importBackup ----
  // (a) variable amount entered for May, still unpaid. The backup has May paid in April (an advance payment).
  // The pre-fix flow inserted the backup payment here: its getPaymentMonthKeys only saw live payments, and the
  // device had none for this bill-month. This assertion guards that.
  {
    const account = await seedAccount("s4a-acc");
    const expense = expenseRow("s4a-e", { amount: null, isVariable: true });
    await insertExpense(expense);
    await upsertMonthlyAmount(db, expense.id, 2026, 4, 1500);
    await assertHeld("(a) unpaid variable month", {
      backup: v12({
        expenses: [expense],
        accounts: [account],
        months: [monthRow(expense.id, 2026, 4, { amount: 1500, paidAt: "2026-04-28T10:00:00.000Z" })],
        transactions: [
          txnRow("s4a-p", account.id, -1500, { expenseId: expense.id, cycleYear: 2026, cycleMonth: 4, createdAt: "2026-04-28T10:00:00.000Z" }),
        ],
      }),
      accountId: account.id,
      month: [expense.id, 2026, 4],
      expectedSummary: summaryOf({ alreadyHere: 4 }),
    });
  }

  // (b) paid, then unpaid with a reversal. The backup's payment id is one the device lacks, so INSERT OR IGNORE
  // alone couldn't stop it.
  {
    const account = await seedAccount("s4b-acc");
    const expense = expenseRow("s4b-e", { amount: 800 });
    await insertExpense(expense);
    const paid = txnRow("s4b-p", account.id, -800, { expenseId: expense.id, cycleYear: 2026, cycleMonth: 4 });
    await insertTransaction(paid);
    await insertTransaction(reversalRow("s4b-r", paid, "2026-05-12T08:00:00.000Z"));
    await setMonth(db, expense.id, 2026, 4, "unpaid", null, null);
    await assertHeld("(b) unpaid after a reversal", {
      backup: v12({
        expenses: [expense],
        accounts: [account],
        months: [monthRow(expense.id, 2026, 4, { amount: 800, paidAt: "2026-05-10T08:00:00.000Z" })],
        transactions: [txnRow("s4b-p-backup", account.id, -800, { expenseId: expense.id, cycleYear: 2026, cycleMonth: 4 })],
      }),
      accountId: account.id,
      month: [expense.id, 2026, 4],
      expectedSummary: summaryOf({ alreadyHere: 4 }),
    });
  }

  // (c) a ₱0 paid month (no payment row).
  {
    const account = await seedAccount("s4c-acc");
    const expense = expenseRow("s4c-e", { amount: null, isVariable: true });
    await insertExpense(expense);
    await setMonth(db, expense.id, 2026, 4, "paid", 0, "2026-05-15T08:00:00.000Z");
    await assertHeld("(c) ₱0 paid month", {
      backup: v12({
        expenses: [expense],
        accounts: [account],
        months: [monthRow(expense.id, 2026, 4, { amount: 500, paidAt: "2026-05-15T08:00:00.000Z" })],
        transactions: [txnRow("s4c-p", account.id, -500, { expenseId: expense.id, cycleYear: 2026, cycleMonth: 4 })],
      }),
      accountId: account.id,
      month: [expense.id, 2026, 4],
      expectedSummary: summaryOf({ alreadyHere: 4 }),
    });
  }

  // (d) a one-off on the device with its live payment (no month row).
  {
    const account = await seedAccount("s4d-acc");
    const expense = expenseRow("s4d-e", {
      amount: 300,
      recurrence: "one-off",
      status: "paid",
      paidDate: "2026-05-03T08:00:00.000Z",
      startYear: null,
      startMonth: null,
    });
    await insertExpense(expense);
    await insertTransaction(txnRow("s4d-p", account.id, -300, { expenseId: expense.id }));
    await assertHeld("(d) live one-off payment", {
      backup: v12({
        expenses: [expense],
        accounts: [account],
        transactions: [txnRow("s4d-p-backup", account.id, -300, { expenseId: expense.id })],
      }),
      accountId: account.id,
      month: null,
      expectedSummary: summaryOf({ alreadyHere: 3 }),
    });
  }

  // A backup reversal whose original payment is skipped: the device still has May paid with live payment P, the
  // backup has P reversed. R may only land with an original this import inserted, so neither row goes in.
  {
    const account = await seedAccount("s4r-acc");
    const expense = expenseRow("s4r-e", { amount: 700 });
    await insertExpense(expense);
    const paid = txnRow("s4r-p", account.id, -700, { expenseId: expense.id, cycleYear: 2026, cycleMonth: 4 });
    await insertTransaction(paid);
    await setMonth(db, expense.id, 2026, 4, "paid", 700, paid.createdAt);
    await assertHeld("reversal of a skipped payment", {
      backup: v12({
        expenses: [expense],
        accounts: [account],
        months: [monthRow(expense.id, 2026, 4, { status: "unpaid", amount: null })],
        transactions: [paid, reversalRow("s4r-r", paid, "2026-05-12T08:00:00.000Z")],
      }),
      accountId: account.id,
      month: [expense.id, 2026, 4],
      expectedSummary: summaryOf({ alreadyHere: 5 }),
    });
    assert.deepEqual(await transactionIds("s4r-r"), [], "reversal of a skipped payment: the reversal was not inserted");
  }

  // A part-paid local month (one live part payment): the backup's different part payments for the same cycle are
  // all skipped, so the month is never topped up.
  {
    const account = await seedAccount("s4q-acc");
    const expense = expenseRow("s4q-e");
    await insertExpense(expense);
    await insertTransaction(txnRow("s4q-local", account.id, -300, { expenseId: expense.id, cycleYear: 2026, cycleMonth: 4 }));
    await setMonth(db, expense.id, 2026, 4, "unpaid", 1000, null);
    await assertHeld("part-paid local month", {
      backup: v12({
        expenses: [expense],
        accounts: [account],
        months: [monthRow(expense.id, 2026, 4, { amount: 1000, paidAt: "2026-05-20T08:00:00.000Z" })],
        transactions: [
          txnRow("s4q-b1", account.id, -400, { expenseId: expense.id, cycleYear: 2026, cycleMonth: 4 }),
          txnRow("s4q-b2", account.id, -600, { expenseId: expense.id, cycleYear: 2026, cycleMonth: 4 }),
        ],
      }),
      accountId: account.id,
      month: [expense.id, 2026, 4],
      expectedSummary: summaryOf({ alreadyHere: 5 }),
    });
    assert.deepEqual(
      (
        await db.getAllAsync(
          "SELECT id FROM account_transactions WHERE expense_id = ? AND cycle_year = 2026 AND cycle_month = 4 ORDER BY id",
          [expense.id]
        )
      ).map((r) => r.id),
      ["s4q-local"],
      "part-paid local month: only the local part payment is on the month"
    );
  }

  // One-offs in one import: a one-off new to the device brings its payment (deducted once); the backup payment of a
  // one-off already here is skipped. Ownership is read before the import, so the new one-off isn't counted as local.
  {
    const account = await seedAccount("s4o-acc");
    const oneOff = (id) =>
      expenseRow(id, { amount: 250, recurrence: "one-off", status: "paid", paidDate: "2026-05-05T08:00:00.000Z", startYear: null, startMonth: null });
    const fresh = oneOff("s4o-new-e");
    const here = oneOff("s4o-here-e");
    await insertExpense(here);
    await insertTransaction(txnRow("s4o-here-p", account.id, -250, { expenseId: here.id }));
    const balanceBefore = await balance(account.id);
    const summary = await runImport(
      v12({
        expenses: [fresh, here],
        accounts: [account],
        transactions: [
          txnRow("s4o-new-p", account.id, -250, { expenseId: fresh.id }),
          txnRow("s4o-here-p-backup", account.id, -250, { expenseId: here.id }),
        ],
      })
    );
    assert.deepEqual(
      await transactionIds("s4o-"),
      ["s4o-acc-open", "s4o-here-p", "s4o-new-p"],
      "one-offs: the new one-off's payment imported, the one already here took none"
    );
    assert.equal(await balance(account.id), balanceBefore - 250, "one-offs: the balance is deducted once");
    assert.deepEqual(
      summary,
      summaryOf({ added: { expenses: 1, transactions: 1 }, alreadyHere: 3 }),
      "one-offs: added.transactions 1, the held one-off's expense and payment already here"
    );
  }

  // No local bill-month state: 2 part payments (the first made in May for the June cycle), a reversal of the first,
  // and the month row all import. Run once with the expense new to the device, once with it already here.
  const partPaidBackup = (prefix, account) => {
    const expense = expenseRow(`${prefix}-e`);
    const first = txnRow(`${prefix}-p1`, account.id, -400, {
      expenseId: expense.id,
      cycleYear: 2026,
      cycleMonth: 5,
      createdAt: "2026-05-20T09:00:00.000Z",
    });
    const second = txnRow(`${prefix}-p2`, account.id, -600, {
      expenseId: expense.id,
      cycleYear: 2026,
      cycleMonth: 5,
      createdAt: "2026-06-02T09:00:00.000Z",
    });
    const reversal = reversalRow(`${prefix}-r1`, first, "2026-06-03T09:00:00.000Z");
    const month = monthRow(expense.id, 2026, 5, { status: "unpaid", amount: 1000 });
    return {
      expense,
      month,
      backup: v12({ expenses: [expense], accounts: [account], transactions: [first, second, reversal], months: [month] }),
    };
  };

  let reimportBackup = null;
  for (const [prefix, isExpenseLocal] of [
    ["s4n", false],
    ["s4m", true],
  ]) {
    const label = isExpenseLocal ? "no local month, expense here" : "no local state, expense new";
    const account = await seedAccount(`${prefix}-acc`);
    const { expense, month, backup } = partPaidBackup(prefix, account);
    if (isExpenseLocal) {
      await insertExpense(expense);
    }
    const balanceBefore = await balance(account.id);
    const summary = await runImport(backup);
    assert.equal(await balance(account.id), balanceBefore - 600, `${label}: the balance moves by the net -600`);
    assert.deepEqual(
      await transactionIds(`${prefix}-p`),
      [`${prefix}-p1`, `${prefix}-p2`],
      `${label}: both part payments imported`
    );
    assert.deepEqual(await transactionIds(`${prefix}-r`), [`${prefix}-r1`], `${label}: the reversal imported`);
    assert.deepEqual(
      await monthInDb(expense.id, 2026, 5),
      { expense_id: expense.id, year: 2026, month: 5, status: "unpaid", amount: 1000, paid_at: null },
      `${label}: the month row imported`
    );
    assert.deepEqual(
      summary,
      summaryOf({
        added: { expenses: isExpenseLocal ? 0 : 1, transactions: 3, months: 1 },
        alreadyHere: isExpenseLocal ? 2 : 1,
      }),
      `${label}: added.transactions and added.months match`
    );
    if (!isExpenseLocal) {
      reimportBackup = backup;
    }
  }

  // Re-importing the same file adds nothing.
  {
    const before = await dumpTables();
    const summary = await runImport(reimportBackup);
    assert.deepEqual(summary, summaryOf({ alreadyHere: 6 }), "re-import: every row is already here");
    assert.equal(await dumpTables(), before, "re-import: every table identical");
  }

  // Unlinked payments: a null-expenseId payment and a payment whose expense is nowhere (deleted) both import.
  // A bill-month whose backup payment sits on a missing account still imports its month row, and the payment counts
  // as unlinked: today's behavior, don't "fix" it.
  {
    const account = await seedAccount("s4u-acc");
    const expense = expenseRow("s4u-e");
    const balanceBefore = await balance(account.id);
    const summary = await runImport(
      v12({
        expenses: [expense],
        accounts: [account],
        transactions: [
          txnRow("s4u-null", account.id, -50),
          txnRow("s4u-gone", account.id, -70, { expenseId: "s4u-deleted-e", cycleYear: 2026, cycleMonth: 4 }),
          txnRow("s4u-missing", "s4u-no-such-acc", -90, { expenseId: expense.id, cycleYear: 2026, cycleMonth: 4 }),
        ],
        months: [monthRow(expense.id, 2026, 4, { amount: 90, paidAt: "2026-05-10T08:00:00.000Z" })],
      })
    );
    assert.deepEqual(await transactionIds("s4u-"), ["s4u-acc-open", "s4u-gone", "s4u-null"], "unlinked: both payments imported");
    assert.equal(await balance(account.id), balanceBefore - 120, "unlinked: the balance moves by both payments");
    assert.equal((await monthInDb(expense.id, 2026, 4))?.status, "paid", "unlinked: the month row of the missing-account payment imported");
    assert.deepEqual(
      summary,
      summaryOf({ added: { expenses: 1, transactions: 2, months: 1 }, alreadyHere: 1, unlinked: 1 }),
      "unlinked: summary"
    );
  }

  // A card bill whose account is neither on the device nor in the backup is not inserted, and counts as unlinked.
  {
    const summary = await runImport(v12({ cardBills: [{ accountId: "s4k-no-such-acc", year: 2026, month: 4, amount: 999 }] }));
    assert.deepEqual(
      await db.getAllAsync("SELECT * FROM card_bills WHERE account_id = ?", ["s4k-no-such-acc"]),
      [],
      "unlinked card bill: not inserted"
    );
    assert.deepEqual(summary, summaryOf({ unlinked: 1 }), "unlinked card bill: counted as unlinked");
  }

  // Older files carry no isStatementAware on a transaction: they import it as 0 and read it back false.
  for (const [label, version] of [["v3", 3], ["v11", 11]]) {
    const prefix = `s4w-${label}`;
    const accountId = `${prefix}-acc`;
    const txnId = `${prefix}-t`;
    const summary = await runImport(
      v12({
        version,
        accounts: [{ id: accountId, name: `${label} card`, type: "credit", createdAt: CREATED }],
        transactions: [{ id: txnId, accountId, kind: "adjust", amount: 250, createdAt: CREATED }],
      })
    );
    assert.equal(summary.added.transactions, 1, `${label} statement flag: the transaction is added`);
    const raw = await db.getFirstAsync("SELECT statement_aware FROM account_transactions WHERE id = ?", [txnId]);
    assert.equal(raw.statement_aware, 0, `${label} statement flag: statement_aware is stored 0`);
    const read = (await getAllTransactions()).find((t) => t.id === txnId);
    assert.equal(read.isStatementAware, false, `${label} statement flag: it reads back isStatementAware false`);
  }

  // A legacy v3 file (no accounts or transactions) imports the months the device lacks and skips one it holds.
  {
    const expense = expenseRow("s4l-e");
    await insertExpense(expense);
    await setMonth(db, expense.id, 2026, 2, "unpaid", null, null);
    const heldBefore = await monthInDb(expense.id, 2026, 2);
    const transactionsBefore = await db.getFirstAsync("SELECT COUNT(*) AS count FROM account_transactions");
    const summary = await runImport({
      version: 3,
      exportedAt: "2024-06-01T00:00:00.000Z",
      expenses: [
        { id: expense.id, name: expense.name, category: CATEGORY, amount: 1000, dueDay: 15, recurrence: "monthly", status: "unpaid", createdAt: CREATED },
      ],
      categories: [],
      months: [
        { expenseId: expense.id, year: 2026, month: 1, status: "paid" },
        { expenseId: expense.id, year: 2026, month: 2, status: "paid" },
      ],
    });
    assert.equal((await monthInDb(expense.id, 2026, 1))?.status, "paid", "legacy v3: the month the device lacked imported");
    assert.deepEqual(await monthInDb(expense.id, 2026, 2), heldBefore, "legacy v3: the month the device holds is unchanged");
    assert.deepEqual(
      await db.getFirstAsync("SELECT COUNT(*) AS count FROM account_transactions"),
      transactionsBefore,
      "legacy v3: no transaction added"
    );
    assert.deepEqual(summary, summaryOf({ added: { months: 1 }, alreadyHere: 2 }), "legacy v3: summary");
  }

  // (e) a one-off unpaid after its payment was reversed; the backup has it paid under a payment id the device lacks.
  // Variant: the same one-off since converted to monthly, with no month rows.
  for (const [prefix, localRecurrence] of [
    ["s4e", "one-off"],
    ["s4e2", "monthly"],
  ]) {
    const label = `(e) one-off reversed, local ${localRecurrence}`;
    const account = await seedAccount(`${prefix}-acc`);
    const backupExpense = expenseRow(`${prefix}-e`, {
      amount: 300,
      recurrence: "one-off",
      status: "paid",
      paidDate: "2026-05-03T08:00:00.000Z",
      startYear: null,
      startMonth: null,
    });
    const localExpense =
      localRecurrence === "one-off"
        ? { ...backupExpense, status: "unpaid", paidDate: null }
        : { ...backupExpense, recurrence: "monthly", status: "unpaid", paidDate: null, startYear: 2026, startMonth: 4 };
    await insertExpense(localExpense);
    const oldPayment = txnRow(`${prefix}-p-old`, account.id, -300, { expenseId: localExpense.id });
    await insertTransaction(oldPayment);
    await insertTransaction(reversalRow(`${prefix}-r-old`, oldPayment, "2026-05-04T08:00:00.000Z"));
    const expenseBefore = (await getAllExpenses()).find((e) => e.id === localExpense.id);
    await assertHeld(label, {
      backup: v12({
        expenses: [backupExpense],
        accounts: [account],
        transactions: [txnRow(`${prefix}-p-new`, account.id, -300, { expenseId: backupExpense.id })],
      }),
      accountId: account.id,
      month: null,
      expectedSummary: summaryOf({ alreadyHere: 3 }),
    });
    const expenseAfter = (await getAllExpenses()).find((e) => e.id === localExpense.id);
    assert.deepEqual(expenseAfter, expenseBefore, `${label}: the expense row is unchanged`);
    assert.equal(expenseAfter.status, "unpaid", `${label}: the expense is still unpaid`);
  }

  // (f) a recurring expense with 2 paid months is deleted on the device, then its earlier backup is restored.
  {
    const account = await seedAccount("s4f-acc");
    const expense = expenseRow("s4f-e", { amount: 500 });
    await insertExpense(expense);
    // March paid on time; April paid in March (advance).
    for (const [month, paidAt] of [
      [2, "2026-03-14T08:00:00.000Z"],
      [3, "2026-03-28T08:00:00.000Z"],
    ]) {
      await setMonth(db, expense.id, 2026, month, "paid", 500, paidAt);
      await insertTransaction(
        txnRow(`s4f-p${month}`, account.id, -500, { expenseId: expense.id, cycleYear: 2026, cycleMonth: month, createdAt: paidAt })
      );
    }
    const backup = v12({
      expenses: (await getAllExpenses()).filter((e) => e.id === expense.id),
      accounts: (await getAllAccounts()).filter((a) => a.id === account.id),
      transactions: (await getAllTransactions()).filter((t) => t.expenseId === expense.id),
      months: (await getAllMonths()).filter((m) => m.expenseId === expense.id),
    });
    assert.equal(backup.transactions.length, 2, "(f) the backup carries both payments");
    assert.equal(backup.months.length, 2, "(f) the backup carries both month rows");

    await removeExpense(expense.id);
    assert.equal(
      (await db.getFirstAsync("SELECT COUNT(*) AS count FROM expense_months WHERE expense_id = ?", [expense.id])).count,
      0,
      "(f) deleting the expense cascaded to its 2 month rows (FK ON DELETE CASCADE)"
    );
    assert.deepEqual(await transactionIds("s4f-p"), ["s4f-p2", "s4f-p3"], "(f) its 2 payments are still live after the delete");

    const countBefore = await db.getFirstAsync("SELECT COUNT(*) AS count FROM account_transactions");
    const balanceBefore = await balance(account.id);
    const summary = await runImport(backup);
    assert.deepEqual(
      (await getAllExpenses()).find((e) => e.id === expense.id),
      backup.expenses[0],
      "(f) the expense row is back"
    );
    for (const month of backup.months) {
      assert.deepEqual(
        (await getAllMonths()).find((m) => m.expenseId === expense.id && m.month === month.month),
        { ...month, status: "paid" },
        `(f) month ${month.month} is back as paid`
      );
    }
    assert.deepEqual(
      await db.getFirstAsync("SELECT COUNT(*) AS count FROM account_transactions"),
      countBefore,
      "(f) no account_transactions row was added"
    );
    assert.equal(await balance(account.id), balanceBefore, "(f) the balance is unchanged");
    assert.deepEqual(
      summary,
      summaryOf({ added: { expenses: 1, months: 2 }, alreadyHere: 3 }),
      "(f) added.expenses 1, added.months 2, added.transactions 0"
    );
  }

  assert.equal(writes.length, writesBeforePart4, "Part 4: no file was written");

  const accountInDb = (id) => db.getFirstAsync("SELECT * FROM accounts WHERE id = ?", [id]);

  // ---- Part 5: Bug 13, account logos ----
  {
    const writesBefore = writes.length;
    const emptyLogos = accountRow("s5a-acc", { logoUri: "gone.png" });
    await runImport(v12({ accounts: [emptyLogos], logos: [] }));
    assert.equal((await accountInDb(emptyLogos.id)).logo_uri, null, "logo: a new account without a logo file gets NULL");

    const noLogosKey = accountRow("s5b-acc", { logoUri: "gone.png" });
    const withoutKey = v12({ accounts: [noLogosKey] });
    delete withoutKey.logos;
    await runImport(withoutKey);
    assert.equal((await accountInDb(noLogosKey.id)).logo_uri, null, "logo: a backup with no logos key → NULL");
    assert.equal(writes.length, writesBefore, "logo: nothing written when there is no logo file");

    const withLogo = accountRow("s5c-acc", { logoUri: "bpi.png" });
    await runImport(v12({ accounts: [withLogo], logos: [{ accountId: withLogo.id, filename: "bpi.png", data: "aGVsbG8=" }] }));
    const restoredName = (await accountInDb(withLogo.id)).logo_uri;
    assert.equal(typeof restoredName, "string", "logo: the restored account has a logo file name");
    assert.notEqual(restoredName, "bpi.png", "logo: the file name is fresh, not the backup's");
    assert.deepEqual(writes.slice(writesBefore), [`${LOGO_DIR}${restoredName}`], "logo: one file written under account-logos/");
    assert.ok(LOGO_DIR.endsWith("/account-logos/"), "logo: LOGO_DIR is the account-logos folder");
    assert.equal(files.get(`${LOGO_DIR}${restoredName}`), "aGVsbG8=", "logo: the file holds the backup's base64 data");

    const existing = accountRow("s5d-acc", { logoUri: "mine.png" });
    await insertAccount(existing);
    const rowBefore = await accountInDb(existing.id);
    const writesBeforeExisting = writes.length;
    const summary = await runImport(
      v12({
        accounts: [{ ...existing, name: "Renamed", logoUri: "theirs.png" }],
        logos: [{ accountId: existing.id, filename: "theirs.png", data: "dGhlaXJz" }],
      })
    );
    assert.deepEqual(await accountInDb(existing.id), rowBefore, "logo: an existing account's row is unchanged");
    assert.equal(writes.length, writesBeforeExisting, "logo: no file written for an existing account");
    assert.deepEqual(summary, summaryOf({ alreadyHere: 1 }), "logo: the existing account counts as already here");
  }

  // ---- Part 6: all or nothing ----
  const s6Rows = (prefix) => {
    const account = accountRow(`${prefix}-acc`, { type: "credit", logoUri: "card.png" });
    const loan = {
      id: `${prefix}-loan`,
      borrower: "Carla",
      principal: 2000,
      accountId: account.id,
      lentAt: "2026-05-01T00:00:00.000Z",
      interest: { type: "none" },
      note: null,
      createdAt: CREATED,
      revertedAt: null,
      photos: ["receipt.jpg"],
    };
    const expense = expenseRow(`${prefix}-e`, { amount: 200 });
    return {
      expense,
      backup: v12({
        expenses: [expense],
        accounts: [account],
        loans: [loan],
        transactions: [txnRow(`${prefix}-p`, account.id, -200, { expenseId: expense.id, cycleYear: 2026, cycleMonth: 4 })],
        months: [monthRow(expense.id, 2026, 4, { amount: 200, paidAt: "2026-05-10T08:00:00.000Z" })],
        cardBills: [{ accountId: account.id, year: 2026, month: 4, amount: 1234 }],
        logos: [{ accountId: account.id, filename: "card.png", data: "bG9nbw==" }],
        loanPhotos: [{ loanId: loan.id, filename: "receipt.jpg", data: "cGhvdG8=" }],
      }),
    };
  };

  // (i) a bad row fails the parse before any file or row is written.
  {
    const { backup } = s6Rows("s6i");
    backup.expenses.push(expenseRow("s6i-bad", { dueDay: 0 }));
    const before = await dumpTables();
    const writesBefore = writes.length;
    await assert.rejects(runImport(backup), { message: DAMAGED_BACKUP }, "(i) a bad row rejects with DAMAGED_BACKUP");
    assert.equal(writes.length, writesBefore, "(i) no logo or photo file was written");
    assert.equal(await dumpTables(), before, "(i) every table identical");
  }

  // (ii) a failure inside the transaction, after the files and the earlier rows went in.
  {
    const { backup } = s6Rows("s6");
    const before = await dumpTables();
    const writesBefore = writes.length;
    failNext(/INSERT OR IGNORE INTO card_bills/);
    await assert.rejects(runImport(backup), /Injected SQLite failure/, "(ii) the injected card-bill failure rejects the import");
    const written = writes.slice(writesBefore);
    assert.equal(written.length, 2, "(ii) the logo and the loan photo were written before the failure");
    for (const filePath of written) {
      assert.equal(files.has(filePath), false, `(ii) the written file ${filePath} was deleted`);
    }
    assert.equal(await dumpTables(), before, "(ii) every table identical: the rows already inserted were rolled back");

    const summary = await runImport(backup);
    assert.deepEqual(
      summary,
      summaryOf({ added: { expenses: 1, accounts: 1, loans: 1, transactions: 1, months: 1, cardBills: 1 } }),
      "(ii) the fault was consumed: the same file imports in full next time"
    );
    const writtenOnSuccess = writes.slice(writesBefore + written.length);
    assert.equal(writtenOnSuccess.length, 2, "(ii) the successful import wrote the logo and the photo");
    for (const filePath of writtenOnSuccess) {
      assert.equal(files.has(filePath), true, `(ii) the file ${filePath} is kept after a successful import`);
    }
  }
} finally {
  cleanUp();
}

console.log("backup-restore-check: ok");
