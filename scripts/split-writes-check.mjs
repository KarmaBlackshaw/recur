// Proves the split-expense SQL on a real temp SQLite file: the migration, the placeholder counts, the four split
// writes (insert / update / remove / revert), a backup round trip over real getAll() rows, and category delete over
// reverted split rows. Real exportBackup can't run in node (expo-file-system), so a device/web export → import stays
// a QA row.
import assert from "node:assert/strict";
import { installExpoSqliteShim } from "./support/expoSqliteShim.mjs";

const shim = await installExpoSqliteShim();
const { CASH_ACCOUNT_ID } = await import("@/constants/accounts");
const { buildSplitPlan } = await import("@/utils/splits/buildSplitPlan");
const { hasValidSplitFields } = await import("@/utils/splits/hasValidSplitFields");
const { withSplitDefaults } = await import("@/utils/splits/withSplitDefaults");
const { buildReversal } = await import("@/utils/reversals/buildReversal");
const { splitImpact } = await import("@/utils/splits/splitImpact");
const { groupRepayments } = await import("@/utils/loans/groupRepayments");
const { inEffectTransactions } = await import("@/utils/reversals/inEffectTransactions");
const { summarizeLoan } = await import("@/utils/loans/summarizeLoan");
const { findOverdraft } = await import("@/utils/accounts/findOverdraft");

const PAID_DATE = "2026-01-05T09:00:00.000Z";

// Every db module of one freshDb() run; import them after the freshDb() they belong to.
async function fresh() {
  const { db, dir } = await shim.freshDb();
  const [accounts, expenses, loans, txns, splitWrites, categories, writeTxn] = await Promise.all([
    import("@/db/accounts"),
    import("@/db/expenses"),
    import("@/db/loans"),
    import("@/db/accountTransactions"),
    import("@/db/splitWrites"),
    import("@/db/categories"),
    import("@/db/withWriteTransaction"),
  ]);
  return { db, dir, accounts, expenses, loans, txns, splitWrites, categories, withWriteTransaction: writeTxn.withWriteTransaction };
}

async function rows(db, table, where = "1", ...params) {
  return db.getAllAsync(`SELECT * FROM ${table} WHERE ${where} ORDER BY id`, ...params);
}

async function countOf(db, table, where = "1", ...params) {
  const row = await db.getFirstAsync(`SELECT COUNT(*) AS count FROM ${table} WHERE ${where}`, ...params);
  return row.count;
}

async function columnsOf(db, table) {
  const info = await db.getAllAsync(`PRAGMA table_info(${table})`);
  return info.map((column) => column.name);
}

const byId = (list) => [...list].sort((a, b) => (a.id < b.id ? -1 : 1));

const NO_EXTRAS = {
  interestRate: null, interestPeriod: null, taxRate: null, creditLimit: null, statementDay: null, dueDay: null,
  reminderDaysBefore: null, color: null, icon: null, logoUri: null, bank: null,
};

// account_transactions.account_id is a FK, so every scenario that writes transactions creates its accounts first.
async function seedAccounts(m) {
  const debit = await m.accounts.insert({ ...NO_EXTRAS, name: "BPI Savings", type: "debit" });
  const credit = await m.accounts.insert({
    ...NO_EXTRAS, name: "BPI Card", type: "credit", creditLimit: 50000, statementDay: 10, dueDay: 25,
  });
  return { cash: CASH_ACCOUNT_ID, debit: debit.id, credit: credit.id };
}

const TYPE_OF = { cash: "cash", debit: "debit", credit: "credit" };

function draftOf({ total, accountId, people, categories, owner = { pinned: null }, splitGroupId = null, paidDate = PAID_DATE, note = "" }) {
  return {
    splitGroupId,
    total,
    accountId,
    paidDate,
    note,
    owner,
    people: people.map((person) => ({ loanId: null, pinned: null, ...person })),
    categories: categories.map((category) => ({ expenseId: null, pinned: null, ...category })),
  };
}

// A new split: ₱total paid from `accountKey`, split with `borrowers`, the owner's share across `categoryNames`.
function newPlan({
  accounts, accountKey, groupId, total = 1000, borrowers = ["Ana", "Ben"], categoryNames = ["Food"], owner, paidDate,
}) {
  const draft = draftOf({
    total,
    accountId: accounts[accountKey],
    owner,
    paidDate,
    people: borrowers.map((borrower) => ({ borrower })),
    categories: categoryNames.map((category) => ({ category })),
  });
  return buildSplitPlan({ draft, accountType: TYPE_OF[accountKey], existing: undefined, splitGroupId: groupId });
}

async function groupRows(db, groupId) {
  return {
    expenses: await rows(db, "expenses", "split_group_id = ?", groupId),
    loans: await rows(db, "loans", "split_group_id = ?", groupId),
    txns: await rows(
      db,
      "account_transactions",
      "expense_id IN (SELECT id FROM expenses WHERE split_group_id = ?) OR loan_id IN (SELECT id FROM loans WHERE split_group_id = ?)",
      groupId,
      groupId
    ),
  };
}

// The group as the app loads it (real getAll() rows), the `existing` an edit plan is built against.
async function loadGroup(m, groupId) {
  return {
    splitGroupId: groupId,
    expenses: (await m.expenses.getAll()).filter((expense) => expense.splitGroupId === groupId),
    loans: (await m.loans.getAll()).filter((loan) => loan.splitGroupId === groupId),
  };
}

const loanOf = (group, borrower) => group.loans.find((loan) => loan.borrower === borrower);

// What a split Delete / Revert touches, computed the way the app does: in-effect rows, active loans, grouped repayments.
async function impactFrom(m, groupId, today) {
  const transactions = inEffectTransactions(await m.txns.getAll());
  const loans = (await m.loans.getAll()).filter((loan) => loan.revertedAt === null);
  const repayments = groupRepayments({ transactions, loans, summaries: {} });
  return splitImpact({
    group: await loadGroup(m, groupId),
    transactions,
    repayments,
    paymentsOf: (loanId) => transactions.filter((txn) => txn.loanId === loanId && txn.kind === "loan_in"),
    today,
  });
}

const round2 = (amount) => Math.round(amount * 100) / 100;

// Σ amount per account_id over every raw account_transactions row, reversals included.
async function balanceByAccount(m) {
  const sums = await m.db.getAllAsync("SELECT account_id AS accountId, SUM(amount) AS balance FROM account_transactions GROUP BY account_id");
  return Object.fromEntries(sums.map(({ accountId, balance }) => [accountId, round2(balance)]));
}

// Every account's balance after = its balance before + Σ `moved` on it (moved: { accountId, amount }[], signed).
async function assertBalancesMoved(m, before, moved, label) {
  const after = await balanceByAccount(m);
  const expected = { ...before };
  for (const { accountId, amount } of moved) {
    expected[accountId] = round2((expected[accountId] ?? 0) + amount);
  }
  for (const accountId of new Set([...Object.keys(after), ...Object.keys(expected)])) {
    assert.equal(after[accountId] ?? 0, expected[accountId] ?? 0, `${label}: balance of ${accountId}`);
  }
}

// Repayment Y pays split loan S1 (y1, debit) and standalone L2 (y2 plus its Overpayment income ey, both on cash). S is
// Ana ₱300 + Ben ₱300 + owner ₱300 on debit, L2 is lent after S. Bystanders go in BEFORE Y: L3 (Cy) with its own
// repayment z and income ez. Ben's loan carries a photo. `cashLent` > 0 also lends that much from cash first (Dan).
async function seedMultiLoan(m, { cashLent = 0 } = {}) {
  const accounts = await seedAccounts(m);
  await m.splitWrites.insertSplit(newPlan({ accounts, accountKey: "debit", groupId: "S", total: 900, borrowers: ["Ana", "Ben"] }));
  const standalone = { accountId: accounts.debit, lentAt: "2026-01-20T09:00:00.000Z", interest: { type: "none" }, note: null, splitGroupId: null };
  const l2 = await m.loans.insert({ ...standalone, borrower: "Ana", principal: 200 });
  const l3 = await m.loans.insert({ ...standalone, borrower: "Cy", principal: 150 });
  if (cashLent > 0) {
    await m.loans.insert({ ...standalone, accountId: accounts.cash, borrower: "Dan", principal: cashLent });
  }
  await m.loans.insertPayments(
    [{ loanId: l3.id, accountId: accounts.debit, amount: 150, paidAt: "2026-02-01T09:00:00.000Z" }],
    { amount: 10, category: "Overpayment" }
  );
  const group = await loadGroup(m, "S");
  const s1 = loanOf(group, "Ana");
  await m.loans.insertPayments(
    [
      { loanId: s1.id, accountId: accounts.debit, amount: 300, paidAt: "2026-02-10T12:00:00.000Z" },
      { loanId: l2.id, accountId: accounts.cash, amount: 200, paidAt: "2026-02-10T12:00:00.000Z" },
    ],
    { amount: 20, category: "Overpayment" }
  );
  await m.loans.setPhotos(loanOf(group, "Ben").id, ["p.jpg"]);
  const only = async (where, ...params) => (await rows(m.db, "account_transactions", where, ...params))[0];
  const ey = await only("kind = 'income' AND loan_id = ?", l2.id);
  return {
    accounts,
    l2,
    l3,
    ey,
    y1: await only("kind = 'loan_in' AND loan_id = ?", s1.id),
    y2: await only("kind = 'loan_in' AND loan_id = ?", l2.id),
    z: await only("kind = 'loan_in' AND loan_id = ?", l3.id),
    ez: await only("kind = 'income' AND loan_id = ?", l3.id),
    // L2, L3 and every row of theirs except ey and ey's reversal: a Delete / Revert of S must leave these untouched.
    bystanders: async () => ({
      loans: await rows(m.db, "loans", "id IN (?, ?)", l2.id, l3.id),
      txns: await rows(
        m.db,
        "account_transactions",
        "loan_id IN (?, ?) AND id != ? AND COALESCE(reverses_id, '') != ?",
        l2.id,
        l3.id,
        ey.id,
        ey.id
      ),
    }),
  };
}

// Whether L2 is still settled by the in-effect repayments on it.
async function isLoanSettled(m, loanId, today) {
  const loan = (await m.loans.getAll()).find(({ id }) => id === loanId);
  const payments = inEffectTransactions(await m.txns.getAll()).filter((txn) => txn.loanId === loanId && txn.kind === "loan_in");
  return summarizeLoan({ loan, payments, today }).isSettled;
}

// A split with a repayment from Ana (loan_in 100 + Overpayment income 20) and a photo on Ben's loan.
async function seedRichSplit(m, accounts, groupId, { categoryNames = ["Food"], photo = "p.jpg" } = {}) {
  await m.splitWrites.insertSplit(newPlan({ accounts, accountKey: "cash", groupId, categoryNames }));
  const group = await loadGroup(m, groupId);
  const ana = loanOf(group, "Ana");
  await m.loans.insertPayments(
    [{ loanId: ana.id, accountId: accounts.cash, amount: 100, paidAt: "2026-01-20T09:00:00.000Z" }],
    { amount: 20, category: "Overpayment" }
  );
  await m.loans.setPhotos(loanOf(group, "Ben").id, [photo]);
  return group;
}

// Reverts a split the way the app does: one buildReversal per live row of the group.
async function revertGroup(m, groupId, revertedAt) {
  const { expenses, loans } = await loadGroup(m, groupId);
  const expenseIds = new Set(expenses.map((expense) => expense.id));
  const loanIds = new Set(loans.map((loan) => loan.id));
  const originals = (await m.txns.getAll()).filter(
    (txn) => txn.kind !== "reversal" && (expenseIds.has(txn.expenseId) || loanIds.has(txn.loanId))
  );
  const reversals = originals.map((txn) => buildReversal(txn, revertedAt));
  await m.splitWrites.revertSplit(groupId, reversals, revertedAt);
  return { originals, reversals };
}

function amountsByAccount(list) {
  const result = {};
  for (const { accountId, amount } of list) {
    (result[accountId] ??= []).push(amount);
  }
  for (const amounts of Object.values(result)) {
    amounts.sort((a, b) => a - b);
  }
  return result;
}

async function snapshot(m) {
  return {
    accounts: await m.accounts.getAll(),
    expenses: await m.expenses.getAll(),
    loans: await m.loans.getAll(),
    transactions: await m.txns.getAll(),
  };
}

// Mirrors parseBackup's split handling over a serialised snapshot.
function parsePayload(json) {
  const raw = JSON.parse(json);
  for (const row of [...raw.expenses, ...raw.loans]) {
    assert.ok(hasValidSplitFields(row), "backup row has valid split fields");
  }
  return {
    accounts: raw.accounts,
    expenses: raw.expenses.map(withSplitDefaults),
    loans: raw.loans.map((loan) => ({ ...withSplitDefaults(loan), photos: loan.photos ?? [] })),
    transactions: raw.transactions.map((txn) => ({
      ...txn,
      reversesId: txn.reversesId ?? null,
      repaymentId: txn.repaymentId ?? null,
    })),
  };
}

// Restores into a fresh DB in FK order: accounts, expenses, loans, non-reversal rows, reversals last.
async function restore(payload) {
  const target = await fresh();
  let cashChanges = null;
  await target.withWriteTransaction(target.db, async (txn) => {
    for (const account of payload.accounts) {
      const changes = await target.accounts.insertWithId(account, txn);
      if (account.id === CASH_ACCOUNT_ID) {
        cashChanges = changes;
      }
    }
    for (const expense of payload.expenses) {
      assert.equal(await target.expenses.insertWithId(expense, txn), 1);
    }
    for (const loan of payload.loans) {
      assert.equal(await target.loans.insertWithId(loan, txn), 1);
    }
    for (const row of payload.transactions.filter((t) => t.kind !== "reversal")) {
      assert.equal(await target.txns.insertWithId(row, txn), 1);
    }
    for (const row of payload.transactions.filter((t) => t.kind === "reversal")) {
      assert.equal(await target.txns.insertWithId(row, txn), 1);
    }
  });
  assert.equal(cashChanges, 0, "the seeded Cash account is not duplicated");
  return target;
}

async function assertRoundTrip(label, source, { stripSplitKeys = false } = {}) {
  const before = await snapshot(source);
  const serialised = JSON.parse(JSON.stringify(before));
  if (stripSplitKeys) {
    for (const row of [...serialised.expenses, ...serialised.loans]) {
      delete row.splitGroupId;
      delete row.revertedAt;
    }
  }
  const payload = parsePayload(JSON.stringify(serialised));
  if (stripSplitKeys) {
    for (const row of [...payload.expenses, ...payload.loans]) {
      assert.equal(row.splitGroupId, null, `${label}: splitGroupId defaults to null`);
      assert.equal(row.revertedAt, null, `${label}: revertedAt defaults to null`);
    }
  }
  const target = await restore(payload);
  const after = await snapshot(target);
  const notCash = (account) => account.id !== CASH_ACCOUNT_ID;
  assert.deepEqual(after.accounts.filter(notCash), before.accounts.filter(notCash), `${label}: accounts`);
  assert.equal(after.accounts.filter((account) => !notCash(account)).length, 1, `${label}: one Cash account`);
  assert.deepEqual(byId(after.expenses), byId(before.expenses), `${label}: expenses`);
  assert.deepEqual(byId(after.loans), byId(before.loans), `${label}: loans`);
  assert.deepEqual(byId(after.transactions), byId(before.transactions), `${label}: transactions`);
}

async function main() {
  // 1. Migration (A17): a pre-split expenses / loans table gains the split columns, keeps its rows, twice in a row.
  {
    const m = await fresh();
    await m.db.execAsync(`
      DROP TABLE expenses;
      CREATE TABLE expenses (
        id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL, amount REAL,
        dueDay INTEGER NOT NULL DEFAULT 1, recurrence TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'unpaid',
        notes TEXT, createdAt TEXT NOT NULL, is_variable INTEGER NOT NULL DEFAULT 0,
        reminder_days_before INTEGER DEFAULT NULL, paid_date TEXT, start_year INTEGER, start_month INTEGER,
        end_year INTEGER, end_month INTEGER, account_id TEXT
      );
      DROP TABLE loans;
      CREATE TABLE loans (
        id TEXT PRIMARY KEY NOT NULL, borrower TEXT NOT NULL, principal REAL NOT NULL, account_id TEXT,
        lent_at TEXT NOT NULL, interest_type TEXT NOT NULL, interest_value REAL, note TEXT, created_at TEXT NOT NULL,
        reverted_at TEXT, photos TEXT NOT NULL DEFAULT '[]'
      );
    `);
    await m.db.runAsync(
      "INSERT INTO expenses (id, name, category, amount, recurrence, status, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ["e-legacy", "Rent", "Housing", 8000, "monthly", "unpaid", "2025-06-01T00:00:00.000Z"]
    );
    await m.db.runAsync(
      "INSERT INTO loans (id, borrower, principal, account_id, lent_at, interest_type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ["l-legacy", "Ana", 500, null, "2025-06-02T00:00:00.000Z", "none", "2025-06-02T00:00:00.000Z"]
    );
    assert.ok(!(await columnsOf(m.db, "expenses")).includes("split_group_id"), "legacy expenses has no split_group_id");
    assert.ok(!(await columnsOf(m.db, "loans")).includes("split_group_id"), "legacy loans has no split_group_id");

    // A new schema module instance runs the real getDB() migration against this file.
    await (await import(new URL("../db/schema.ts?legacy=1", import.meta.url).href)).getDB();
    const expenseColumns = await columnsOf(m.db, "expenses");
    const loanColumns = await columnsOf(m.db, "loans");
    assert.ok(expenseColumns.includes("split_group_id") && expenseColumns.includes("reverted_at"), "expenses migrated");
    assert.ok(loanColumns.includes("split_group_id"), "loans migrated");
    const [expense] = await rows(m.db, "expenses");
    assert.deepEqual(
      [expense.id, expense.name, expense.amount, expense.split_group_id, expense.reverted_at],
      ["e-legacy", "Rent", 8000, null, null]
    );
    const [loan] = await rows(m.db, "loans");
    assert.deepEqual([loan.id, loan.borrower, loan.principal, loan.split_group_id], ["l-legacy", "Ana", 500, null]);

    // Idempotent: a second run adds nothing and throws nothing.
    await (await import(new URL("../db/schema.ts?legacy=2", import.meta.url).href)).getDB();
    assert.deepEqual(await columnsOf(m.db, "expenses"), expenseColumns);
    assert.deepEqual(await columnsOf(m.db, "loans"), loanColumns);
    const [legacy] = await m.expenses.getAll();
    assert.deepEqual([legacy.id, legacy.splitGroupId, legacy.revertedAt], ["e-legacy", null, null]);
    console.log("1 migration ok");
  }

  // 2. Placeholders (A18): every column lines up, so the split fields come back intact.
  {
    const m = await fresh();
    const expense = {
      id: "e1", name: "", category: "Food", amount: 250, dueDay: 1, recurrence: "one-off", status: "paid",
      isVariable: false, reminderDaysBefore: null, notes: "dinner", createdAt: "2026-01-01T00:00:00.000Z",
      paidDate: "2026-01-01T00:00:00.000Z", startYear: null, startMonth: null, endYear: null, endMonth: null,
      accountId: CASH_ACCOUNT_ID, splitGroupId: "g1", revertedAt: "2026-01-01T00:00:00.000Z",
    };
    const loan = {
      id: "l1", borrower: "Ana", principal: 250, accountId: CASH_ACCOUNT_ID, lentAt: "2026-01-01T00:00:00.000Z",
      interest: { type: "fixed", amount: 10 }, note: "dinner", createdAt: "2026-01-01T00:00:00.000Z",
      revertedAt: null, photos: ["x.jpg"], splitGroupId: "g1",
    };
    assert.equal(await m.expenses.insertWithId(expense), 1);
    assert.equal(await m.loans.insertWithId(loan), 1);
    assert.deepEqual(await m.expenses.getAll(), [expense]);
    assert.deepEqual(await m.loans.getAll(), [loan]);
    console.log("2 placeholders ok");
  }

  // 3. insertSplit (A19): rows, signs per account type, FK on a missing account, atomicity.
  {
    const m = await fresh();
    const accounts = await seedAccounts(m);
    for (const accountKey of ["cash", "debit", "credit"]) {
      const groupId = `g-${accountKey}`;
      const plan = newPlan({ accounts, accountKey, groupId });
      await m.splitWrites.insertSplit(plan);
      const sign = accountKey === "credit" ? 1 : -1;
      const { expenses, loans, txns } = await groupRows(m.db, groupId);

      assert.equal(expenses.length, 1, `${accountKey}: one expense`);
      const [expense] = expenses;
      assert.deepEqual(
        [expense.amount, expense.status, expense.recurrence, expense.split_group_id, expense.paid_date, expense.category],
        [333.34, "paid", "one-off", groupId, PAID_DATE, "Food"]
      );
      assert.equal(expense.reverted_at, null);

      const payments = txns.filter((txn) => txn.kind === "payment");
      assert.equal(payments.length, 1, `${accountKey}: one payment`);
      assert.deepEqual(
        [payments[0].amount, payments[0].expense_id, payments[0].created_at, payments[0].account_id],
        [sign * 333.34, expense.id, PAID_DATE, accounts[accountKey]]
      );

      assert.equal(loans.length, 2, `${accountKey}: two loans`);
      assert.deepEqual(loans.map((loan) => loan.borrower).sort(), ["Ana", "Ben"]);
      const loanOuts = txns.filter((txn) => txn.kind === "loan_out");
      assert.equal(loanOuts.length, 2, `${accountKey}: two loan_out rows`);
      for (const loan of loans) {
        assert.deepEqual([loan.principal, loan.split_group_id, loan.reverted_at], [333.33, groupId, null]);
        const [out] = loanOuts.filter((txn) => txn.loan_id === loan.id);
        assert.deepEqual([out.amount, out.account_id, out.created_at], [sign * 333.33, accounts[accountKey], PAID_DATE]);
      }
      assert.equal(txns.length, 3, `${accountKey}: payment + two loan_out, nothing else`);

      // One sign source: the payment sign comes from the plan, the loan_out sign from the account row.
      const written = txns.map((txn) => ({ accountId: txn.account_id, amount: txn.amount }));
      assert.deepEqual(amountsByAccount(written), amountsByAccount(plan.changes), `${accountKey}: written = plan.changes`);
      for (const change of plan.changes) {
        assert.equal(Math.sign(change.amount), sign, `${accountKey}: change sign`);
      }
    }
    console.log("3 insertSplit rows + signs ok");
  }
  {
    const m = await fresh();
    const accounts = await seedAccounts(m);
    const counts = async () => [
      await countOf(m.db, "expenses"), await countOf(m.db, "loans"), await countOf(m.db, "account_transactions"),
    ];

    const orphan = newPlan({ accounts: { ...accounts, cash: "no-such-account" }, accountKey: "cash", groupId: "g-orphan" });
    await assert.rejects(m.splitWrites.insertSplit(orphan), /FOREIGN KEY/);
    assert.deepEqual(await counts(), [0, 0, 0], "a missing account leaves zero rows");

    const plan = newPlan({ accounts, accountKey: "cash", groupId: "g-atomic" });
    const broken = { ...plan, loans: [plan.loans[0], { ...plan.loans[1], input: { ...plan.loans[1].input, borrower: null } }] };
    await assert.rejects(m.splitWrites.insertSplit(broken), /NOT NULL/);
    assert.deepEqual(await counts(), [0, 0, 0], "a mid-write throw leaves zero rows");
    console.log("3 insertSplit FK + atomicity ok");
  }

  // 4. updateSplit (A20): keep Ana, drop Ben, add Cy, change the amount, drop a category.
  {
    const m = await fresh();
    const accounts = await seedAccounts(m);
    const groupId = "g-edit";
    await seedRichSplit(m, accounts, groupId, { categoryNames: ["Food", "Transport"], photo: "a.jpg" });
    let group = await loadGroup(m, groupId);
    const seededAna = loanOf(group, "Ana");
    await m.loans.update(seededAna.id, { ...seededAna, interest: { type: "fixed", amount: 50 } });
    group = await loadGroup(m, groupId);
    const ana = loanOf(group, "Ana");
    const ben = loanOf(group, "Ben");
    const food = group.expenses.find((expense) => expense.category === "Food");
    const transport = group.expenses.find((expense) => expense.category === "Transport");
    const anaRepayments = await rows(m.db, "account_transactions", "loan_id = ? AND kind IN ('loan_in', 'income')", ana.id);
    assert.deepEqual(anaRepayments.map((txn) => txn.kind).sort(), ["income", "loan_in"]);
    const transportPayment = await rows(m.db, "account_transactions", "expense_id = ?", transport.id);
    assert.equal(transportPayment.length, 1);

    const draft = draftOf({
      splitGroupId: groupId,
      total: 1500,
      accountId: accounts.cash,
      people: [{ borrower: "Ana", loanId: ana.id }, { borrower: "Cy" }],
      categories: [{ category: "Food", expenseId: food.id }],
    });
    const plan = buildSplitPlan({ draft, accountType: "cash", existing: group, splitGroupId: groupId });
    const removedPhotos = await m.splitWrites.updateSplit(plan);
    assert.deepEqual(removedPhotos, ["a.jpg"], "returns the removed loans' photo names");

    const [anaRow] = await rows(m.db, "loans", "id = ?", ana.id);
    assert.deepEqual(
      [anaRow.created_at, anaRow.interest_type, anaRow.interest_value, anaRow.split_group_id, anaRow.principal],
      [ana.createdAt, "fixed", 50, groupId, 500]
    );
    assert.deepEqual(
      (await rows(m.db, "account_transactions", "loan_id = ? AND kind IN ('loan_in', 'income')", ana.id)),
      anaRepayments,
      "Ana's repayment rows survive the edit"
    );
    const anaOuts = await rows(m.db, "account_transactions", "loan_id = ? AND kind = 'loan_out'", ana.id);
    assert.deepEqual(anaOuts.map((txn) => txn.amount), [-500], "Ana's loan_out replaced, not duplicated");

    assert.equal(await countOf(m.db, "loans", "id = ?", ben.id), 0, "Ben's loan removed");
    assert.equal(await countOf(m.db, "account_transactions", "loan_id = ?", ben.id), 0, "Ben's rows removed");

    const [cy] = await rows(m.db, "loans", "borrower = 'Cy'");
    assert.deepEqual([cy.split_group_id, cy.principal], [groupId, 500]);
    const cyOuts = await rows(m.db, "account_transactions", "loan_id = ? AND kind = 'loan_out'", cy.id);
    assert.deepEqual(cyOuts.map((txn) => txn.amount), [-500], "Cy added with a loan_out");

    const [foodRow] = await rows(m.db, "expenses", "id = ?", food.id);
    assert.deepEqual([foodRow.amount, foodRow.split_group_id], [500, groupId]);
    const foodPayments = await rows(m.db, "account_transactions", "kind = 'payment' AND expense_id = ?", food.id);
    assert.deepEqual(foodPayments.map((txn) => txn.amount), [-500], "Food's payment replaced, not duplicated");

    assert.equal(await countOf(m.db, "expenses", "id = ?", transport.id), 0, "removed category's expense deleted");
    assert.equal(await countOf(m.db, "account_transactions", "expense_id = ?", transport.id), 0, "and its payment");

    // split_group_id is write-once: a spread of the loaded row can't clear or move it.
    const edited = await loadGroup(m, groupId);
    const loadedAna = loanOf(edited, "Ana");
    const anaGroup = async () => (await rows(m.db, "loans", "id = ?", ana.id))[0].split_group_id;
    await m.loans.update(ana.id, { ...loadedAna, splitGroupId: null });
    assert.equal(await anaGroup(), groupId, "loans.update with splitGroupId null keeps the group");
    await m.loans.update(ana.id, { ...loadedAna, splitGroupId: "other" });
    assert.equal(await anaGroup(), groupId, "loans.update with another splitGroupId keeps the group");
    await m.withWriteTransaction(m.db, (txn) => m.loans.updateLoanInTxn(txn, ana.id, { ...loadedAna, splitGroupId: "other" }));
    assert.equal(await anaGroup(), groupId, "updateLoanInTxn keeps the group");
    assert.equal(await countOf(m.db, "account_transactions", "loan_id = ? AND kind = 'loan_out'", ana.id), 1);

    const loadedFood = edited.expenses.find((expense) => expense.id === food.id);
    await m.withWriteTransaction(m.db, (txn) =>
      m.expenses.update(txn, food.id, { ...loadedFood, splitGroupId: null, revertedAt: null })
    );
    await m.withWriteTransaction(m.db, (txn) =>
      m.expenses.update(txn, food.id, { ...loadedFood, splitGroupId: "other", revertedAt: "2026-02-01T00:00:00.000Z" })
    );
    const [foodAfter] = await rows(m.db, "expenses", "id = ?", food.id);
    assert.deepEqual([foodAfter.split_group_id, foodAfter.reverted_at], [groupId, null], "expenses.update keeps both fields");
    assert.equal(await countOf(m.db, "account_transactions", "kind = 'payment' AND expense_id = ?", food.id), 1);
    console.log("4 updateSplit ok");
  }

  // 5. removeSplit (A21): every row of the group goes, a bystander group stays, photo names come back.
  {
    const m = await fresh();
    const accounts = await seedAccounts(m);
    await m.splitWrites.insertSplit(newPlan({ accounts, accountKey: "debit", groupId: "g-keep" }));
    const keepBefore = await groupRows(m.db, "g-keep");
    await seedRichSplit(m, accounts, "g-live");
    const live = await groupRows(m.db, "g-live");
    assert.deepEqual(live.txns.map((txn) => txn.kind).sort(), ["income", "loan_in", "loan_out", "loan_out", "payment"]);

    assert.deepEqual(await m.splitWrites.removeSplit("g-live"), ["p.jpg"], "returns the photo names");
    assert.deepEqual(await groupRows(m.db, "g-live"), { expenses: [], loans: [], txns: [] });
    const liveTxnIds = live.txns.map((txn) => txn.id);
    assert.equal(await countOf(m.db, "account_transactions", `id IN (${liveTxnIds.map(() => "?").join(", ")})`, ...liveTxnIds), 0);
    assert.deepEqual(await groupRows(m.db, "g-keep"), keepBefore, "another group is untouched");
    assert.deepEqual(await m.splitWrites.removeSplit("g-live"), [], "a second call returns []");
    console.log("5 removeSplit live ok");
  }
  {
    const m = await fresh();
    const accounts = await seedAccounts(m);
    await seedRichSplit(m, accounts, "g-reverted");
    const { originals } = await revertGroup(m, "g-reverted", "2026-02-01T00:00:00.000Z");
    const originalIds = originals.map((txn) => txn.id);
    const inOriginals = `reverses_id IN (${originalIds.map(() => "?").join(", ")})`;
    assert.equal(await countOf(m.db, "account_transactions", inOriginals, ...originalIds), originals.length);

    assert.deepEqual(await m.splitWrites.removeSplit("g-reverted"), ["p.jpg"]);
    assert.equal(await countOf(m.db, "account_transactions", inOriginals, ...originalIds), 0, "reversal rows go with their originals");
    assert.deepEqual(
      [await countOf(m.db, "expenses"), await countOf(m.db, "loans"), await countOf(m.db, "account_transactions")],
      [0, 0, 0]
    );
    assert.deepEqual(await m.splitWrites.removeSplit("g-reverted"), []);

    // The reverses_id cascade on its own: deleting an original takes its reversal with it.
    await seedRichSplit(m, accounts, "g-cascade");
    const { originals: cascadeOriginals } = await revertGroup(m, "g-cascade", "2026-02-01T00:00:00.000Z");
    const [first] = cascadeOriginals;
    assert.equal(await countOf(m.db, "account_transactions", "reverses_id = ?", first.id), 1);
    await m.withWriteTransaction(m.db, (txn) => txn.runAsync("DELETE FROM account_transactions WHERE id = ?", [first.id]));
    assert.equal(await countOf(m.db, "account_transactions", "reverses_id = ?", first.id), 0, "reverses_id cascades");
    console.log("5 removeSplit reverted ok");
  }

  // 6. revertSplit (A22): one reversal per original, reverted_at on every row, a second revert refused.
  {
    const m = await fresh();
    const accounts = await seedAccounts(m);
    await seedRichSplit(m, accounts, "g-revert");
    const revertedAt = "2026-02-01T00:00:00.000Z";
    const { originals, reversals } = await revertGroup(m, "g-revert", revertedAt);
    assert.equal(originals.length, 5);
    for (const original of originals) {
      const reversalRows = await rows(m.db, "account_transactions", "reverses_id = ?", original.id);
      assert.equal(reversalRows.length, 1, "one reversal per original");
      assert.equal(reversalRows[0].amount, -original.amount);
    }
    const { expenses, loans } = await groupRows(m.db, "g-revert");
    for (const row of [...expenses, ...loans]) {
      assert.equal(row.reverted_at, revertedAt, "reverted_at set on every group row");
    }
    const group = await loadGroup(m, "g-revert");
    assert.deepEqual([group.expenses.length, group.loans.length], [1, 2], "getAll() still returns reverted rows");

    const before = await groupRows(m.db, "g-revert");
    await assert.rejects(m.splitWrites.revertSplit("g-revert", reversals, "2026-03-01T00:00:00.000Z"), /Already reverted/);
    await assert.rejects(m.splitWrites.revertSplit("g-revert", [], "2026-03-01T00:00:00.000Z"), /Already reverted/);
    assert.deepEqual(await groupRows(m.db, "g-revert"), before, "a refused revert changes nothing");
    console.log("6 revertSplit ok");
  }

  // 7. Backup round trip (A24) over real getAll() rows; every plan is dated in the past.
  {
    const m = await fresh();
    const accounts = await seedAccounts(m);
    await m.splitWrites.insertSplit(newPlan({ accounts, accountKey: "credit", groupId: "g-active" }));
    await assertRoundTrip("(a) active split", m);
  }
  {
    const m = await fresh();
    const accounts = await seedAccounts(m);
    await m.splitWrites.insertSplit(newPlan({ accounts, accountKey: "debit", groupId: "g-reverted" }));
    await revertGroup(m, "g-reverted", new Date().toISOString());
    const { expenses, loans } = await loadGroup(m, "g-reverted");
    assert.ok([...expenses, ...loans].every((row) => row.revertedAt !== null));
    await assertRoundTrip("(b) reverted split", m);
  }
  {
    const m = await fresh();
    const accounts = await seedAccounts(m);
    await seedRichSplit(m, accounts, "g-repaid");
    await assertRoundTrip("(c) split with loan_in + Overpayment", m);
  }
  {
    const m = await fresh();
    await seedAccounts(m);
    const expense = m.expenses.newExpense({
      name: "Rent", category: "Housing", amount: 8000, dueDay: 5, recurrence: "monthly", status: "unpaid",
      isVariable: false, reminderDaysBefore: null, paidDate: null, accountId: null,
    });
    await m.withWriteTransaction(m.db, (txn) => m.expenses.insert(txn, expense));
    await m.loans.insert({
      borrower: "Dan", principal: 700, accountId: CASH_ACCOUNT_ID, lentAt: PAID_DATE, interest: { type: "none" }, note: null,
    });
    await assertRoundTrip("(d) v11 payload without split keys", m, { stripSplitKeys: true });
    await assertRoundTrip("(e) non-split rows with null fields", m);
  }
  console.log("7 backup round trip ok");

  // 8. Category delete over a reverted split: reverted rows still count and move with the category.
  {
    const m = await fresh();
    const accounts = await seedAccounts(m);
    await m.splitWrites.insertSplit(newPlan({ accounts, accountKey: "cash", groupId: "g-cat" }));
    await revertGroup(m, "g-cat", "2026-02-01T00:00:00.000Z");
    const food = (await m.categories.getAllWithIds("expense")).find((category) => category.name === "Food");
    assert.equal(await m.categories.countCategoryUses(food.id), 1, "the reverted expense is counted");
    await assert.rejects(m.categories.deleteCategory(food.id), /Food is in use/);
    await m.categories.deleteCategory(food.id, "Other");
    const [expense] = (await loadGroup(m, "g-cat")).expenses;
    assert.deepEqual([expense.category, expense.revertedAt], ["Other", "2026-02-01T00:00:00.000Z"]);
    const names = await m.categories.getAll("expense");
    assert.ok(!names.includes("Food"), "Food deleted");
    const orphans = await countOf(m.db, "expenses", "category NOT IN (SELECT name FROM categories WHERE kind = 'expense')");
    assert.equal(orphans, 0, "no expense names a missing category");
    console.log("8 category delete with reverted rows ok");
  }

  // 9. Multi-loan Delete (A10): one repayment pays split loan S1 and standalone L2, and its Overpayment income lands on
  // L2 (the last payment's loan). Deleting the split must take that income too.
  {
    const m = await fresh();
    const { l2, ey, y2, bystanders } = await seedMultiLoan(m);
    const group = await loadGroup(m, "S");
    const impact = await impactFrom(m, "S", "2026-03-01");
    assert.equal(impact.photoCount, 1, "Ben's photo is counted");
    assert.deepEqual(impact.extraTransactionIds, [ey.id], "only ey sits outside the group");
    assert.equal(impact.rows.length, 5, "payment, two loan_outs, y1 and ey");
    const bystandersBefore = await bystanders();
    const before = await balanceByAccount(m);

    const photos = await m.splitWrites.removeSplit("S", impact.extraTransactionIds);

    assert.deepEqual(photos, ["p.jpg"], "removeSplit hands back the photo names");
    assert.equal(
      await countOf(m.db, "account_transactions", "id = ?", ey.id),
      0,
      "ey (₱20.00 Overpayment income on L2) must go with the split"
    );
    const goneExpenses = group.expenses.map((expense) => expense.id);
    const goneLoans = group.loans.map((loan) => loan.id);
    const ofGroup = `expense_id IN (${goneExpenses.map(() => "?").join(", ")}) OR loan_id IN (${goneLoans.map(() => "?").join(", ")})`;
    assert.equal(await countOf(m.db, "account_transactions", ofGroup, ...goneExpenses, ...goneLoans), 0, "no row of the group is left");
    assert.deepEqual(await groupRows(m.db, "S"), { expenses: [], loans: [], txns: [] });
    assert.equal(await countOf(m.db, "account_transactions", "id = ?", y2.id), 1, "y2 stays");
    assert.equal(await countOf(m.db, "loans", "id = ?", l2.id), 1, "L2 stays");
    assert.equal(await isLoanSettled(m, l2.id, "2026-03-01"), true, "L2 is still settled by y2");
    assert.deepEqual(await bystanders(), bystandersBefore, "L2, L3, y2, z and ez are byte-identical");
    await assertBalancesMoved(
      m,
      before,
      impact.rows.map(({ accountId, amount }) => ({ accountId, amount: -amount })),
      "delete"
    );
    assert.equal(
      await countOf(m.db, "account_transactions", "reverses_id IS NOT NULL AND reverses_id NOT IN (SELECT id FROM account_transactions)"),
      0,
      "no orphan reversal"
    );
    console.log("9 multi-loan delete ok");
  }

  // 9b. Delete atomicity: ey is deleted AFTER the group's own rows (removeByGroup, removeGroupLoansInTxn, then the
  // extras), so a failure on ey proves the group deletes rolled back too. Were the order reversed this would prove less.
  {
    const m = await fresh();
    const { accounts, ey } = await seedMultiLoan(m);
    const impact = await impactFrom(m, "S", "2026-03-01");
    const tables = async () => ({
      expenses: await rows(m.db, "expenses"),
      loans: await rows(m.db, "loans"),
      txns: await rows(m.db, "account_transactions"),
    });
    const before = await tables();
    await m.db.execAsync(
      `CREATE TRIGGER boom BEFORE DELETE ON account_transactions WHEN OLD.id = '${ey.id}' BEGIN SELECT RAISE(ABORT, 'boom'); END`
    );
    await assert.rejects(m.splitWrites.removeSplit("S", impact.extraTransactionIds), /boom/);
    assert.deepEqual(await tables(), before, "a failed delete leaves every table untouched");
    const loansAfter = await loadGroup(m, "S");
    assert.deepEqual([loansAfter.expenses.length, loansAfter.loans.length], [1, 2], "the group's expenses and loans are all there");
    assert.equal(await countOf(m.db, "account_transactions", "id = ?", ey.id), 1, "ey is still there");
    assert.deepEqual(loanOf(loansAfter, "Ben").photos, ["p.jpg"], "the photo is intact");

    await m.db.execAsync("DROP TRIGGER boom");
    assert.deepEqual(await m.splitWrites.removeSplit("S", impact.extraTransactionIds), ["p.jpg"], "the real delete succeeds");
    assert.deepEqual(await groupRows(m.db, "S"), { expenses: [], loans: [], txns: [] });
    assert.equal(await countOf(m.db, "account_transactions", "id = ?", ey.id), 0);

    // A stale extra id (already deleted elsewhere) deletes nothing and does not stop the group delete.
    await m.splitWrites.insertSplit(newPlan({ accounts, accountKey: "debit", groupId: "S2" }));
    assert.equal((await groupRows(m.db, "S2")).loans.length, 2);
    await m.splitWrites.removeSplit("S2", ["no-such-id"]);
    assert.deepEqual(await groupRows(m.db, "S2"), { expenses: [], loans: [], txns: [] }, "S2 is gone");
    console.log("9b delete atomicity ok");
  }

  // 9c. Overdraft mirror of useSplits' two gates over the real ledger: Cash holds ₱10.00 after Y (Dan took ₱210.00
  // out first, y2 + ey put ₱220.00 in), so taking ey leaves it ₱10.00 short; without ey there is nothing to refuse.
  {
    const m = await fresh();
    const { accounts, ey } = await seedMultiLoan(m, { cashLent: 210 });
    const impact = await impactFrom(m, "S", "2026-03-01");
    const accountList = await m.accounts.getAll();
    const transactions = await m.txns.getAll();
    const reversals = impact.rows.map((txn) => buildReversal(txn, "2026-03-01T00:00:00.000Z"));
    const gates = ({ ids, changes }) => ({
      delete: findOverdraft({ accounts: accountList, transactions, changes: [], isReplaced: (txn) => ids.has(txn.id) }),
      revert: findOverdraft({ accounts: accountList, transactions, changes }),
    });

    const withEy = gates({ ids: new Set(impact.transactionIds), changes: reversals });
    assert.deepEqual([withEy.delete?.account.id, withEy.delete?.shortfall], [accounts.cash, 10], "Delete names Cash, ₱10.00 short");
    assert.deepEqual([withEy.revert?.account.id, withEy.revert?.shortfall], [accounts.cash, 10], "Revert names Cash, ₱10.00 short");

    const withoutEy = gates({
      ids: new Set(impact.transactionIds.filter((id) => id !== ey.id)),
      changes: reversals.filter((reversal) => reversal.reversesId !== ey.id),
    });
    assert.equal(withoutEy.delete, undefined, "Delete without ey is allowed");
    assert.equal(withoutEy.revert, undefined, "Revert without ey is allowed");
    console.log("9c overdraft mirror ok");
  }

  // 10. Multi-loan Revert (A10): the reversals include ey, y2 is left alone, and every balance moves by exactly them.
  {
    const m = await fresh();
    const { l2, l3, ey, y2, bystanders } = await seedMultiLoan(m);
    const now = "2026-03-01T00:00:00.000Z";
    const impact = await impactFrom(m, "S", "2026-03-01");
    const reversals = impact.rows.map((txn) => buildReversal(txn, now));
    const bystandersBefore = await bystanders();
    const before = await balanceByAccount(m);
    const ledgerBefore = await countOf(m.db, "account_transactions");

    await m.splitWrites.revertSplit("S", reversals, now);

    const reversalRows = await rows(m.db, "account_transactions", "kind = 'reversal'");
    assert.equal(reversalRows.length, impact.rows.length, "one reversal per impact row");
    assert.deepEqual(
      reversalRows.map((row) => row.reverses_id).sort(),
      impact.rows.map((row) => row.id).sort(),
      "each impact row is reversed once"
    );
    assert.equal(await countOf(m.db, "account_transactions", "reverses_id = ?", ey.id), 1, "ey is reversed");
    assert.equal(await countOf(m.db, "account_transactions", "reverses_id = ?", y2.id), 0, "y2 is not reversed");
    assert.equal(await countOf(m.db, "account_transactions"), ledgerBefore + impact.rows.length, "nothing else was written");
    assert.equal(await isLoanSettled(m, l2.id, "2026-03-01"), true, "L2 is still settled by y2");
    const { expenses, loans } = await groupRows(m.db, "S");
    for (const row of [...expenses, ...loans]) {
      assert.equal(row.reverted_at, now, "reverted_at set on every row of the group");
    }
    assert.deepEqual(
      (await rows(m.db, "loans", "id IN (?, ?)", l2.id, l3.id)).map((loan) => loan.reverted_at),
      [null, null],
      "L2 and L3 stay live"
    );
    assert.deepEqual(await bystanders(), bystandersBefore, "L2, L3, y2, z and ez are byte-identical");
    await assertBalancesMoved(m, before, reversals, "revert");
    console.log("10 multi-loan revert ok");
  }

  // 10b. Revert atomicity: the impact and its reversals are built BEFORE ey is reversed on its own, so the stale set
  // still carries ey (rebuilding the impact would drop it from the in-effect view and pass for the wrong reason).
  // ey is the last row, so the four reversals before it are written and must roll back with it.
  {
    const m = await fresh();
    const { ey } = await seedMultiLoan(m);
    const now = "2026-03-01T00:00:00.000Z";
    const impact = await impactFrom(m, "S", "2026-03-01");
    const reversals = impact.rows.map((txn) => buildReversal(txn, now));
    const eyRow = impact.rows.find((row) => row.id === ey.id);
    await m.withWriteTransaction(m.db, (txn) => m.txns.insertReversalRows(txn, [buildReversal(eyRow, now)]));
    const ledgerBefore = await rows(m.db, "account_transactions");
    assert.equal(await countOf(m.db, "account_transactions", "kind = 'reversal'"), 1);

    await assert.rejects(m.splitWrites.revertSplit("S", reversals, now), /Already reverted/);

    assert.deepEqual(await rows(m.db, "account_transactions"), ledgerBefore, "no reversal beyond ey's was kept");
    const { expenses, loans } = await groupRows(m.db, "S");
    assert.deepEqual([...expenses, ...loans].map((row) => row.reverted_at), [null, null, null], "the group is still live");
    console.log("10b revert atomicity ok");
  }

  // 11. Zero owner share: a split of loans only (0 expense rows) inserts, updates 0 → 1 → 0, deletes and reverts.
  {
    const m = await fresh();
    const accounts = await seedAccounts(m);
    const loanOuts = (groupId) =>
      countOf(m.db, "account_transactions", "kind = 'loan_out' AND loan_id IN (SELECT id FROM loans WHERE split_group_id = ?)", groupId);
    await m.splitWrites.insertSplit(
      newPlan({ accounts, accountKey: "debit", groupId: "Z0", total: 600, categoryNames: [], owner: { pinned: 0 } })
    );
    assert.deepEqual(
      [await countOf(m.db, "expenses"), await countOf(m.db, "loans", "split_group_id = 'Z0'"), await loanOuts("Z0")],
      [0, 2, 2],
      "0 expenses, 2 loans, 2 loan_outs"
    );

    // 0 → 1: the owner takes a share (₱900 over three), one category.
    const peopleOf = (group) => group.loans.map(({ id, borrower }) => ({ borrower, loanId: id }));
    const up = buildSplitPlan({
      draft: draftOf({
        total: 900, accountId: accounts.debit, splitGroupId: "Z0", people: peopleOf(await loadGroup(m, "Z0")),
        categories: [{ category: "Food" }],
      }),
      accountType: "debit",
      existing: await loadGroup(m, "Z0"),
      splitGroupId: "Z0",
    });
    assert.deepEqual([up.expenses.length, up.removedExpenseIds], [1, []]);
    await m.splitWrites.updateSplit(up);
    const [expense] = (await loadGroup(m, "Z0")).expenses;
    assert.equal(expense.amount, 300, "the owner's expense row is ₱300.00");
    assert.equal(await countOf(m.db, "account_transactions", "kind = 'payment' AND expense_id = ?", expense.id), 1);
    assert.equal(await loanOuts("Z0"), 2);

    // 1 → 0: the owner takes nothing again; the expense goes with its payment row.
    const down = buildSplitPlan({
      draft: draftOf({
        total: 600, accountId: accounts.debit, splitGroupId: "Z0", owner: { pinned: 0 },
        people: peopleOf(await loadGroup(m, "Z0")), categories: [],
      }),
      accountType: "debit",
      existing: await loadGroup(m, "Z0"),
      splitGroupId: "Z0",
    });
    assert.deepEqual([down.expenses.length, down.removedExpenseIds], [0, [expense.id]]);
    await m.splitWrites.updateSplit(down);
    assert.deepEqual([await countOf(m.db, "expenses"), await countOf(m.db, "account_transactions", "kind = 'payment'")], [0, 0]);
    assert.deepEqual([await loanOuts("Z0"), await countOf(m.db, "loans")], [2, 2], "the loans are kept");
    console.log("11 zero owner share insert + update ok");
  }

  // 11b / 11c. Delete and Revert of a loans-only split that Ana has repaid (₱300 + ₱20 Overpayment income).
  const seedZeroOwner = async () => {
    const m = await fresh();
    const accounts = await seedAccounts(m);
    await m.splitWrites.insertSplit(
      newPlan({ accounts, accountKey: "debit", groupId: "Z0", total: 600, categoryNames: [], owner: { pinned: 0 } })
    );
    const ana = loanOf(await loadGroup(m, "Z0"), "Ana");
    await m.loans.insertPayments(
      [{ loanId: ana.id, accountId: accounts.debit, amount: 300, paidAt: "2026-02-10T12:00:00.000Z" }],
      { amount: 20, category: "Overpayment" }
    );
    return m;
  };
  {
    const m = await seedZeroOwner();
    const impact = await impactFrom(m, "Z0", "2026-03-01");
    assert.deepEqual([impact.expenseCount, impact.loanCount, impact.rows.length], [0, 2, 4], "2 loan_outs, loan_in, income");
    assert.deepEqual(impact.extraTransactionIds, []);
    const before = await balanceByAccount(m);
    await m.splitWrites.removeSplit("Z0", impact.extraTransactionIds);
    assert.deepEqual(
      [await countOf(m.db, "loans"), await countOf(m.db, "expenses"), await countOf(m.db, "account_transactions")],
      [0, 0, 0],
      "every loan, loan_in and income row of the group is gone"
    );
    await assertBalancesMoved(m, before, impact.rows.map(({ accountId, amount }) => ({ accountId, amount: -amount })), "zero-owner delete");
    console.log("11 zero owner share delete ok");
  }
  {
    const m = await seedZeroOwner();
    const now = "2026-03-01T00:00:00.000Z";
    const impact = await impactFrom(m, "Z0", "2026-03-01");
    const reversals = impact.rows.map((txn) => buildReversal(txn, now));
    const before = await balanceByAccount(m);
    await m.splitWrites.revertSplit("Z0", reversals, now);
    assert.equal(await countOf(m.db, "account_transactions", "kind = 'reversal'"), 4, "each of the 4 rows is reversed");
    assert.deepEqual(
      (await rows(m.db, "loans")).map((loan) => loan.reverted_at),
      [now, now],
      "both loans are reverted"
    );
    await assertBalancesMoved(m, before, reversals, "zero-owner revert");
    const ledger = await rows(m.db, "account_transactions");
    await assert.rejects(m.splitWrites.revertSplit("Z0", reversals, now), /Already reverted/);
    await assert.rejects(m.splitWrites.revertSplit("Z0", [], now), /Already reverted/);
    assert.deepEqual(await rows(m.db, "account_transactions"), ledger, "a refused revert changes nothing");
    console.log("11 zero owner share revert ok");
  }
}

try {
  await main();
} finally {
  await shim.cleanup();
}

console.log("split-writes-check passed");
