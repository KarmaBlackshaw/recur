// insertCardBillPayment against the app's real schema: `expo-sqlite` resolves to scripts/expo-sqlite-shim.mjs, so the
// real getDB() builds every table in a temp file and the real getAll()s read the result back. Payment rows mirror
// AccountContext.buildTransferRows for a card payment, with an unrelated income leg listed first.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../", import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "expo-sqlite") {
      return nextResolve(new URL("scripts/expo-sqlite-shim.mjs", root).href, context);
    }
    if (specifier.startsWith("@/")) {
      return nextResolve(new URL(`${specifier.slice(2)}.ts`, root).href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { getDB } = await import("../db/schema.ts");
const { getAll: getAccounts } = await import("../db/accounts.ts");
const { getAll: getLedger, insertCardBillPayment, emptyTxnFields } = await import("../db/accountTransactions.ts");
const { getAll: getOverrides, setAmount } = await import("../db/cardBills.ts");
const { cardBillsFor } = await import("../utils/accounts/cardBillsFor.ts");
const { inEffectTransactions } = await import("../utils/reversals/inEffectTransactions.ts");
const { statementOverride } = await import("../utils/accounts/statementOverride.ts");
const { cardBillOwed } = await import("../utils/accounts/cardBillOwed.ts");
const { round } = await import("../utils/round.ts");

const db = await getDB();
const at = (d, h = 12) => new Date(2027, 0, d, h);
const created = new Date(2026, 10, 1).toISOString();
await db.runAsync(
  "INSERT INTO accounts (id, name, type, created_at) VALUES (?, ?, ?, ?)",
  ["bpi", "BPI", "debit", created]
);
await db.runAsync(
  "INSERT INTO accounts (id, name, type, statement_day, due_day, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  ["c", "Card", "credit", 5, 20, created]
);

let passed = 0;
const reset = async () => {
  await db.runAsync("DELETE FROM account_transactions");
  await db.runAsync("DELETE FROM card_bills");
};
const seed = async (id, accountId, kind, amount, when, cycle = null) => {
  await db.runAsync(
    "INSERT INTO account_transactions (id, account_id, kind, amount, cycle_year, cycle_month, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [id, accountId, kind, amount, cycle?.year ?? null, cycle?.month ?? null, when.toISOString()]
  );
};
const ledgerCount = async () => (await db.getFirstAsync("SELECT COUNT(*) AS n FROM account_transactions")).n;
const january = async (now, transactions) => {
  const [accounts, ledger, billOverrides] = await Promise.all([getAccounts(), getLedger(), getOverrides()]);
  const bills = cardBillsFor({
    accounts,
    transactions: transactions ?? inEffectTransactions(ledger),
    billOverrides,
    year: 2027,
    month: 0,
    now,
  });
  return bills.find((b) => b.account.id === "c");
};
const pick = ({ amount, isEstimate, paid, remaining, isPaid }) => ({ amount, isEstimate, paid, remaining, isPaid });

const paymentRows = ({ amount, when, fromId = "bpi" }) => {
  const transferId = `tr-${when.getTime()}-${amount}`;
  const createdAt = when.toISOString();
  const row = (accountId, kind, value, extra = {}) => ({
    ...emptyTxnFields(),
    accountId,
    kind,
    amount: value,
    transferId,
    createdAt,
    ...extra,
  });
  return [
    row("bpi", "income", 40, { category: "Transfer" }),
    row(fromId, "transfer", -amount),
    row("c", "transfer", -amount, { cycleYear: 2027, cycleMonth: 0 }),
    row(fromId, "fee", -25),
  ];
};
const check = async (name, run) => {
  await reset();
  await run();
  passed++;
  console.log(`ok - ${name}`);
};

await check("valid statement + payment are both written", async () => {
  await seed("charge", "c", "payment", 14000, new Date(2026, 11, 20));
  const rows = paymentRows({ amount: 15000, when: at(12) });
  const inserted = await insertCardBillPayment(rows, { accountId: "c", year: 2027, month: 0, amount: 15000 });
  assert.deepEqual(await getOverrides(), [{ accountId: "c", year: 2027, month: 0, amount: 15000 }]);
  assert.equal(inserted.length, 4);
  assert.deepEqual(
    inserted.map(({ id, ...rest }) => rest),
    rows
  );
  const ledger = await getLedger();
  assert.deepEqual(
    inserted.map((t) => t.id).sort(),
    ledger.filter((t) => t.id !== "charge").map((t) => t.id).sort()
  );
  assert.deepEqual(pick(await january(at(12, 20))), { amount: 15000, isEstimate: false, paid: 15000, remaining: 0, isPaid: true });
  const withoutBillRow = ledger.filter((t) => !(t.accountId === "c" && t.cycleYear === 2027));
  assert.equal((await january(at(12, 20), withoutBillRow)).paid, 0, "only the bill-tagged card row pays the bill");
});

await check("an FK failure on the second row keeps the old statement and writes no rows", async () => {
  await setAmount("c", 2027, 0, 14000);
  const rows = paymentRows({ amount: 15000, when: at(12), fromId: "ghost" });
  await assert.rejects(
    insertCardBillPayment(rows, { accountId: "c", year: 2027, month: 0, amount: 15000 }),
    /FOREIGN KEY/
  );
  assert.deepEqual(await getOverrides(), [{ accountId: "c", year: 2027, month: 0, amount: 14000 }]);
  assert.equal(await ledgerCount(), 0);
});

await check("an unknown account in the statement fails on card_bills and writes no rows", async () => {
  const rows = paymentRows({ amount: 15000, when: at(12) });
  await assert.rejects(
    insertCardBillPayment(rows, { accountId: "ghost", year: 2027, month: 0, amount: 15000 }),
    /FOREIGN KEY/
  );
  assert.deepEqual(await getOverrides(), []);
  assert.equal(await ledgerCount(), 0);
});

await check("a null statement writes the rows and no card_bills row", async () => {
  const inserted = await insertCardBillPayment(paymentRows({ amount: 15000, when: at(12) }), null);
  assert.equal(inserted.length, 4);
  assert.equal(await ledgerCount(), 4);
  assert.deepEqual(await getOverrides(), []);
});

await check("empty rows + a statement writes only the statement", async () => {
  const inserted = await insertCardBillPayment([], { accountId: "c", year: 2027, month: 0, amount: 15000 });
  assert.deepEqual(inserted, []);
  assert.equal(await ledgerCount(), 0);
  assert.deepEqual(await getOverrides(), [{ accountId: "c", year: 2027, month: 0, amount: 15000 }]);
});

await check("a statement replaces an existing one", async () => {
  await setAmount("c", 2027, 0, 14000);
  await insertCardBillPayment(paymentRows({ amount: 15000, when: at(12) }), { accountId: "c", year: 2027, month: 0, amount: 15000 });
  assert.deepEqual(await getOverrides(), [{ accountId: "c", year: 2027, month: 0, amount: 15000 }]);
});

await check("setAmount without a connection writes through the main one", async () => {
  await setAmount("c", 2027, 1, 500);
  assert.deepEqual(await getOverrides(), [{ accountId: "c", year: 2027, month: 1, amount: 500 }]);
});

// `typed` is the statement field's text (null leaves the 15000 estimate in it); `amount` and `owes` are the literals the
// real helpers must produce. A shape that owes nothing writes its statement alone (F2); a ₱0 statement is valid (D9).
const shapes = [
  { name: "untouched estimate", typed: null, priorPaid: 0, amount: 15000, owes: 15000 },
  { name: "typed higher", typed: "18000", priorPaid: 0, amount: 18000, owes: 18000 },
  { name: "typed lower", typed: "12000", priorPaid: 0, amount: 12000, owes: 12000 },
  { name: "typed below what is already paid", typed: "8000", priorPaid: 10000, amount: 8000, owes: 0 },
  { name: "typed zero", typed: "0", priorPaid: 0, amount: 0, owes: 0 },
];
for (const day of [3, 12, 25]) {
  for (const shape of shapes) {
    await check(`sweep Jan ${day}: ${shape.name} → paid off`, async () => {
      const now = at(day, 20);
      await seed("charge", "c", "payment", 15000, new Date(2026, 11, 20));
      if (shape.priorPaid > 0) {
        await seed("prior-out", "bpi", "transfer", -shape.priorPaid, at(2));
        await seed("prior-in", "c", "transfer", -shape.priorPaid, at(2), { year: 2027, month: 0 });
      }
      const before = await january(now);
      const statement = statementOverride(shape.typed ?? String(before.amount), before) ?? null;
      const owed = cardBillOwed(statement, before);
      assert.equal(owed, shape.owes, `owed ${owed}`);
      const override = statement == null ? null : { accountId: "c", year: 2027, month: 0, amount: statement };
      const rowsBefore = await ledgerCount();
      if (owed > 0) {
        await insertCardBillPayment(paymentRows({ amount: owed, when: at(day) }), override);
      } else {
        assert.deepEqual(await insertCardBillPayment([], override), []);
        assert.equal(await ledgerCount(), rowsBefore, "owing nothing adds no payment row");
      }
      const after = await january(now);
      assert.deepEqual(
        await getOverrides(),
        shape.typed == null ? [] : [{ accountId: "c", year: 2027, month: 0, amount: shape.amount }]
      );
      assert.equal(after.amount, shape.amount);
      assert.equal(after.remaining, 0, `remaining ${after.remaining} (owed ${owed})`);
      assert.equal(after.isPaid, true);
      assert.equal(round(after.paid, 2), round(after.amount, 2), `paid ${after.paid} vs amount ${after.amount}`);
    });
  }
}

console.log(`${passed} passed, 0 failed`);
