import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import dayjs from "dayjs";

const root = new URL("../", import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      return nextResolve(new URL(`${specifier.slice(2)}.ts`, root).href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { accountBalances } = await import("../utils/accounts/accountBalances.ts");
const { cardBillsFor } = await import("../utils/accounts/cardBillsFor.ts");
const { cardLedger } = await import("../utils/accounts/cardLedger.ts");
const { dueBillFor } = await import("../utils/accounts/dueBillFor.ts");
const { payBillTarget } = await import("../utils/accounts/payBillTarget.ts");
const { suggestCard } = await import("../utils/accounts/suggestCard.ts");
const { billDates, isBillTbd, openCardBills, unsettledDebitIds } = await import("../utils/cardBills.ts");
const { nextOccurrence } = await import("../utils/dateHelpers.ts");
const { round } = await import("../utils/round.ts");

// Issue #184: a typed statement amount must count toward the card's balance, available credit, later bills,
// settled charges and the Pay bill target. Every expected value is the design's worked oracle
// (docs/research/design/fix-card-balance.md § "Worked oracle (A3)"). Made-up data only.

let passed = 0;
const failures = [];
const show = (value) => JSON.stringify(value instanceof Set ? [...value].sort() : value) ?? "undefined";
const check = (id, actual, expected) => {
  try {
    assert.deepEqual(actual instanceof Set ? [...actual].sort() : actual, expected instanceof Set ? [...expected].sort() : expected);
    passed++;
    console.log(`ok   ${id}`);
  } catch {
    failures.push(id);
    console.log(`FAIL ${id}: expected ${show(expected)}, got ${show(actual)}`);
  }
};

// ---------- fixtures ----------
const at = (y, m, d, h = 10, min = 0, s = 0) => new Date(y, m, d, h, min, s);
const cutoffEnd = (y, m, d) => dayjs(new Date(y, m, d)).endOf("day").toISOString();

const acct = (id, extra = {}) => ({
  id,
  name: id,
  type: "credit",
  sortOrder: 0,
  interestRate: null,
  interestPeriod: null,
  taxRate: null,
  interestAccruedThrough: null,
  creditLimit: 480000,
  statementDay: 5,
  dueDay: 29,
  reminderDaysBefore: null,
  color: null,
  icon: null,
  logoUri: null,
  bank: null,
  archivedAt: null,
  createdAt: at(2026, 9, 1, 9).toISOString(),
  ...extra,
});
const txn = (id, accountId, kind, amount, when, extra = {}) => ({
  id,
  accountId,
  kind,
  amount,
  expenseId: null,
  cycleYear: null,
  cycleMonth: null,
  transferId: null,
  note: null,
  category: null,
  loanId: null,
  reversesId: null,
  repaymentId: null,
  createdAt: when.toISOString(),
  ...extra,
});
const flagged = { isStatementAware: true };
// Keyed by the bill's DUE month, 0-based.
const ovr = (accountId, year, month, amount) => ({ accountId, year, month, amount });

const EW = acct("ew", { createdAt: at(2026, 9, 19, 9).toISOString() });
const BPI = acct("bpi", { creditLimit: 490000 });
const T = acct("t", { creditLimit: 100000 });
const S = acct("s");
const N = acct("n");
const Y = acct("y", { createdAt: at(2026, 0, 1, 9).toISOString() });
const TI = acct("ti", { statementDay: 9, dueDay: 30, createdAt: at(2026, 9, 19, 22, 58).toISOString() });

const ewO = txn("o", "ew", "adjust", 15426.95, at(2026, 9, 19, 9));
const ewT1 = txn("t1", "ew", "transfer", -15426.95, at(2026, 9, 29));
const ewT2 = txn("t2", "ew", "transfer", -15427, at(2026, 10, 29));
const ewRows = [ewO, ewT1, ewT2];
const ewNov = ovr("ew", 2026, 10, 15427);
const ewC2 = txn("c2", "ew", "payment", 500, at(2026, 10, 20));

// The app's view of one moment: `now` is both the bills' clock and the Pay bill `today`.
const world = ({ accounts, rows, overrides = [], now }) => {
  const balances = accountBalances({ accounts, transactions: rows, billOverrides: overrides });
  const balance = (id) => round(balances[id] ?? 0, 2);
  const account = (id) => accounts.find((a) => a.id === id);
  const getCardBills = (year, month) =>
    cardBillsFor({ accounts, transactions: rows, billOverrides: overrides, year, month, now });
  const ledger = (id) =>
    cardLedger({ account: account(id), txns: rows.filter((r) => r.accountId === id), billOverrides: overrides });
  return {
    balance,
    available: (id) => round(account(id).creditLimit - balance(id), 2),
    owed: () => round(accounts.filter((a) => a.type === "credit").reduce((sum, a) => sum + (balances[a.id] ?? 0), 0), 2),
    getCardBills,
    bill: (id, year, month) => getCardBills(year, month).find((b) => b.account.id === id),
    ledger,
    shape: (id) => ledger(id).map((r) => [r.id, round(r.amount, 2)]),
    unlogged: (id, key) => {
      const row = ledger(id).find((r) => r.id === `unlogged:${key}`);
      return row ? { amount: round(row.amount, 2), createdAt: row.createdAt } : null;
    },
    unsettled: (id) => unsettledDebitIds(ledger(id)),
    due: (id) => dueBillFor({ account: account(id), getCardBills, today: now }),
    target: (id) => payBillTarget({ account: account(id), getCardBills, today: now }),
  };
};

// Only the keys the oracle states; `tbd` is isBillTbd, `ym` is [year, month].
const view = (bill, expected) =>
  bill
    ? Object.fromEntries(
        Object.keys(expected).map((key) => {
          if (key === "tbd") {
            return [key, isBillTbd(bill)];
          }
          if (key === "ym") {
            return [key, [bill.year, bill.month]];
          }
          return [key, bill[key]];
        })
      )
    : null;
const checkBill = (id, bill, expected) => check(id, view(bill, expected), expected);
const ym = (bill) => (bill ? [bill.year, bill.month] : null);

// ---------- 1: #184 exact numbers ----------
{
  const w = world({ accounts: [EW, BPI], rows: ewRows, overrides: [ewNov], now: at(2026, 10, 30, 12) });
  check("1 balance", w.balance("ew"), 0);
  check("1 available", w.available("ew"), 480000);
  check("1 netWorth.owed", w.owed(), 0);
  checkBill("1 Nov bill", w.bill("ew", 2026, 10), { estimate: 0, amount: 15427, paid: 15427, remaining: 0, isPaid: true });
  checkBill("1 Dec bill", w.bill("ew", 2026, 11), { estimate: 0, amount: 0, isEstimate: true, tbd: true });
  check("1 unsettled", w.unsettled("ew"), new Set());
  check("1 unlogged:2026-10 row", w.unlogged("ew", "2026-10"), { amount: 15427, createdAt: cutoffEnd(2026, 10, 5) });
  const pick = suggestCard({ accounts: [EW, BPI], getBalance: w.balance, today: at(2026, 10, 30, 12) });
  check("1 suggestCard winner", pick?.account.id, "bpi");
}

// ---------- 2: charges logged after the statement was typed ----------
{
  const c1 = txn("c1", "ew", "payment", 3000, at(2026, 9, 25));
  const w = world({ accounts: [EW], rows: [...ewRows, c1], overrides: [ewNov], now: at(2026, 10, 30, 12) });
  check("2a balance", w.balance("ew"), 0);
  check("2a available", w.available("ew"), 480000);
  checkBill("2a Nov bill", w.bill("ew", 2026, 10), { estimate: 3000, amount: 15427, paid: 15427, remaining: 0 });
  check("2a unlogged Nov", w.unlogged("ew", "2026-10")?.amount, 12427);
  check("2a unsettled", w.unsettled("ew"), new Set());
}
{
  const w = world({ accounts: [EW], rows: [...ewRows, ewC2], overrides: [ewNov], now: at(2026, 10, 30, 12) });
  check("2b balance", w.balance("ew"), 500);
  check("2b available", w.available("ew"), 479500);
  checkBill("2b Nov bill", w.bill("ew", 2026, 10), { isPaid: true, remaining: 0 });
  checkBill("2b Dec bill", w.bill("ew", 2026, 11), { estimate: 500, amount: 500, paid: 0, remaining: 500, isEstimate: true });
  check("2b unlogged Nov", w.unlogged("ew", "2026-10")?.amount, 15427);
  check("2b unsettled", w.unsettled("ew"), new Set(["c2"]));
}

// ---------- 3: typed amounts in two consecutive months ----------
const dec10 = at(2026, 11, 10, 12);
{
  const rows = [txn("p", "t", "transfer", -10000, at(2026, 10, 29))];
  const w = world({ accounts: [T], rows, overrides: [ovr("t", 2026, 10, 10000), ovr("t", 2026, 11, 3000)], now: dec10 });
  check("3a balance", w.balance("t"), 3000);
  check("3a available", w.available("t"), 97000);
  checkBill("3a Nov bill", w.bill("t", 2026, 10), { estimate: 0, amount: 10000, paid: 10000, remaining: 0 });
  checkBill("3a Dec bill", w.bill("t", 2026, 11), { estimate: 0, amount: 3000, paid: 0, remaining: 3000 });
  check("3a unlogged Nov, Dec", [w.unlogged("t", "2026-10")?.amount, w.unlogged("t", "2026-11")?.amount], [10000, 3000]);
}
{
  const w = world({ accounts: [T], rows: [], overrides: [ovr("t", 2026, 10, 10000), ovr("t", 2026, 11, 15000)], now: dec10 });
  check("3b balance", w.balance("t"), 15000);
  check("3b available", w.available("t"), 85000);
  checkBill("3b Nov bill", w.bill("t", 2026, 10), { estimate: 0, amount: 10000, paid: 0, remaining: 10000 });
  checkBill("3b Dec estimate", w.bill("t", 2026, 11), { estimate: 10000 });
  checkBill("3b Dec amount/paid/remaining", w.bill("t", 2026, 11), { amount: 15000, paid: 0, remaining: 15000 });
  check("3b unlogged Dec", w.unlogged("t", "2026-11")?.amount, 5000);
  const open = openCardBills(w.getCardBills, dec10, 1).map((b) => [b.month, b.remaining]);
  check("3b openCardBills", open, [[10, 10000], [11, 5000]]);
}
{
  const rows = [txn("p", "t", "transfer", -4000, at(2026, 10, 29))];
  const w = world({ accounts: [T], rows, overrides: [ovr("t", 2026, 10, 10000), ovr("t", 2026, 11, 8000)], now: dec10 });
  check("3c balance", w.balance("t"), 8000);
  check("3c available", w.available("t"), 92000);
  checkBill("3c Nov bill", w.bill("t", 2026, 10), { estimate: 0, amount: 10000, paid: 4000, remaining: 6000 });
  checkBill("3c Dec estimate", w.bill("t", 2026, 11), { estimate: 6000 });
  checkBill("3c Dec amount/paid/remaining", w.bill("t", 2026, 11), { amount: 8000, paid: 0, remaining: 8000 });
  check("3c unlogged Dec", w.unlogged("t", "2026-11")?.amount, 2000);
}

// ---------- 3d / 7: a real overpayment stays a credit ----------
const over = txn("p", "t", "transfer", -12000, at(2026, 10, 29));
{
  const w = world({ accounts: [T], rows: [over], overrides: [ovr("t", 2026, 10, 10000), ovr("t", 2026, 11, 0)], now: dec10 });
  check("3d-i balance", w.balance("t"), -2000);
  check("3d-i available", w.available("t"), 102000);
  checkBill("3d-i Dec bill", w.bill("t", 2026, 11), { estimate: 0, amount: 0, isPaid: true });
  check("3d-i no Dec unlogged", w.unlogged("t", "2026-11"), null);
}
{
  const w = world({ accounts: [T], rows: [over], overrides: [ovr("t", 2026, 10, 10000), ovr("t", 2026, 11, 1000)], now: dec10 });
  check("3d-ii balance", w.balance("t"), 1000);
  check("3d-ii available", w.available("t"), 99000);
  checkBill("3d-ii Dec bill", w.bill("t", 2026, 11), { estimate: 0, amount: 1000, paid: 0, remaining: 1000 });
  check("3d-ii unlogged Dec", w.unlogged("t", "2026-11")?.amount, 3000);
}
{
  const rows = [over, txn("c", "t", "payment", 500, at(2026, 11, 1))];
  const w = world({ accounts: [T], rows, overrides: [ovr("t", 2026, 10, 10000), ovr("t", 2026, 11, 0)], now: dec10 });
  check("3d-iii balance", w.balance("t"), -1500);
  check("3d-iii available", w.available("t"), 101500);
  checkBill("3d-iii Dec bill", w.bill("t", 2026, 11), { estimate: 0, amount: 0 });
  check("3d-iii no Dec unlogged", w.unlogged("t", "2026-11"), null);
}

// ---------- 4: typed amount lower than logged ----------
{
  const rows = [txn("c", "t", "payment", 3000, at(2026, 9, 20))];
  const w = world({ accounts: [T], rows, overrides: [ovr("t", 2026, 10, 2000)], now: at(2026, 10, 10, 12) });
  check("4 balance", w.balance("t"), 3000);
  check("4 available", w.available("t"), 97000);
  checkBill("4 Nov bill", w.bill("t", 2026, 10), { estimate: 3000, amount: 2000, paid: 0, remaining: 2000 });
  check("4 no unlogged row", w.unlogged("t", "2026-10"), null);
}

// ---------- 5: partial payment ----------
{
  const rows = [txn("p", "t", "transfer", -5000, at(2026, 10, 20))];
  const w = world({ accounts: [T], rows, overrides: [ovr("t", 2026, 10, 15427)], now: at(2026, 10, 25, 12) });
  check("5 balance", w.balance("t"), 10427);
  check("5 available", w.available("t"), 89573);
  checkBill("5 Nov bill", w.bill("t", 2026, 10), { estimate: 0, amount: 15427, paid: 5000, remaining: 10427, isPaid: false });
}

// ---------- 6: clearing the typed amount ----------
{
  const w = world({ accounts: [EW], rows: ewRows, now: at(2026, 10, 30, 12) });
  check("6 balance", w.balance("ew"), -15427);
  check("6 available", w.available("ew"), 495427);
  checkBill("6 Nov bill", w.bill("ew", 2026, 10), { estimate: 0, amount: 0, tbd: true });
  check("6 ledger === rows", w.shape("ew"), [["o", 15426.95], ["t1", -15426.95], ["t2", -15427]]);
}

// ---------- 7: real overpayment, with and without the typed amount ----------
{
  const rows = [txn("c", "t", "payment", 10000, at(2026, 9, 20)), over];
  for (const [label, overrides] of [["7(i)", []], ["7(ii)", [ovr("t", 2026, 10, 10000)]]]) {
    const w = world({ accounts: [T], rows, overrides, now: at(2026, 10, 30, 12) });
    check(`${label} balance`, w.balance("t"), -2000);
    check(`${label} available`, w.available("t"), 102000);
    checkBill(`${label} Nov bill`, w.bill("t", 2026, 10), { estimate: 10000, amount: 10000, paid: 10000, remaining: 0 });
  }
  const w = world({ accounts: [T], rows, overrides: [ovr("t", 2026, 10, 10000)], now: at(2026, 10, 30, 12) });
  check("7(ii) shortfall 0, no row", w.unlogged("t", "2026-10"), null);
}

// ---------- 8: a manual adjust the owner already added ----------
const sNov = ovr("s", 2026, 10, 15427);
const sT = txn("t", "s", "transfer", -15427, at(2026, 10, 29));
const sA = txn("a", "s", "adjust", 15427, at(2026, 10, 30, 11));
{
  const w = world({ accounts: [S], rows: [sT, sA], overrides: [sNov], now: at(2026, 10, 30, 12) });
  check("8a balance", w.balance("s"), 0);
  check("8a available", w.available("s"), 480000);
  checkBill("8a Nov bill", w.bill("s", 2026, 10), { estimate: 0, amount: 15427, paid: 15427, remaining: 0 });
  check("8a ledger a at 0", w.ledger("s").find((r) => r.id === "a")?.amount, 0);
}
{
  const rows = [sT, sA, txn("c", "s", "payment", 500, at(2026, 10, 20))];
  const w = world({ accounts: [S], rows, overrides: [sNov], now: at(2026, 10, 30, 12) });
  check("8b balance", w.balance("s"), 500);
  check("8b available", w.available("s"), 479500);
  checkBill("8b Dec bill", w.bill("s", 2026, 11), { estimate: 500, amount: 500, isEstimate: true });
  check("8b unsettled", w.unsettled("s"), new Set(["c"]));
}
{
  const rows = [sT, sA, txn("b", "s", "adjust", 500, at(2026, 11, 1), flagged)];
  const w = world({ accounts: [S], rows, overrides: [sNov], now: at(2026, 11, 1, 12) });
  check("8c balance", w.balance("s"), 500);
  check("8c available", w.available("s"), 479500);
}
{
  const now = at(2026, 11, 1, 12);
  const w = world({ accounts: [EW], rows: [...ewRows, txn("b", "ew", "adjust", 500, at(2026, 11, 1), flagged)], overrides: [ewNov], now });
  check("8d balance (flagged)", w.balance("ew"), 500);
  check("8d available (flagged)", w.available("ew"), 479500);
  const legacy = world({ accounts: [EW], rows: [...ewRows, txn("b", "ew", "adjust", 500, at(2026, 11, 1))], overrides: [ewNov], now });
  check("8d control balance (unflagged)", legacy.balance("ew"), 0);
}
{
  const overrides = [];
  const rows = [];
  for (let month = 0; month < 12; month++) {
    overrides.push(ovr("y", 2026, month, 15000));
    const { dueDate } = billDates(5, 29, 2026, month);
    rows.push(txn(`p${month}`, "y", "transfer", -15000, at(2026, month, dueDate.getDate())));
  }
  const now = at(2026, 11, 30, 12);
  check("8e balance before b", world({ accounts: [Y], rows, overrides, now }).balance("y"), 0);
  const w = world({ accounts: [Y], rows: [...rows, txn("b", "y", "adjust", 500, at(2026, 11, 30, 11), flagged)], overrides, now });
  check("8e balance after b", w.balance("y"), 500);
  check("8e available after b", w.available("y"), 479500);
}
{
  const tiOct = ovr("ti", 2026, 9, 42423.03);
  const now = at(2026, 9, 26, 17, 22);
  const o = txn("o", "ti", "adjust", 42423.03, at(2026, 9, 19, 22, 58));
  const p = txn("p", "ti", "adjust", -42423.03, at(2026, 9, 26, 16, 51));
  const unlogged = ["unlogged:2026-9", 42423.03];

  const f = world({ accounts: [TI], rows: [o], overrides: [tiOct], now });
  check("8f balance", f.balance("ti"), 42423.03);
  checkBill("8f Oct bill", f.bill("ti", 2026, 9), { estimate: 0, amount: 42423.03, paid: 0, remaining: 42423.03 });
  check("8f ledger o at 0", f.ledger("ti").find((r) => r.id === "o")?.amount, 0);

  const g = world({ accounts: [TI], rows: [o, p], overrides: [tiOct], now });
  check("8g balance", g.balance("ti"), 0);
  checkBill("8g Oct bill", g.bill("ti", 2026, 9), { isPaid: true });
  check("8g ledger shape", g.shape("ti"), [unlogged, ["o", 0], ["p", -42423.03]]);

  const r1 = txn("r1", "ti", "adjust", 42423, at(2026, 9, 26, 16, 52));
  const r2 = txn("r2", "ti", "adjust", 0.03, at(2026, 9, 26, 16, 52, 30));
  const h = world({ accounts: [TI], rows: [o, p, r1, r2], overrides: [tiOct], now });
  check("8h balance", h.balance("ti"), 42423.03);
  checkBill("8h Oct bill", h.bill("ti", 2026, 9), { paid: 0, remaining: 42423.03 });
  check("8h ledger shape", h.shape("ti"), [unlogged, ["o", 0], ["p", -42423.03], ["r1", 42423], ["r2", 0.03]]);

  const i = world({ accounts: [TI], rows: [o, p, txn("r1", "ti", "adjust", 20000, at(2026, 9, 26, 16, 52))], overrides: [tiOct], now });
  check("8i balance", i.balance("ti"), 20000);
  checkBill("8i Oct bill", i.bill("ti", 2026, 9), { remaining: 20000 });
  check("8i ledger shape", i.shape("ti"), [unlogged, ["o", 0], ["p", -42423.03], ["r1", 20000]]);
}

// ---------- 9: no typed amount, adjusted from the credit to 0 ----------
const nT = txn("t", "n", "transfer", -15427, at(2026, 10, 29));
const nA = txn("a", "n", "adjust", 15427, at(2026, 10, 30, 11));
for (const [label, a] of [["9a unflagged", nA], ["9a flagged", { ...nA, ...flagged }]]) {
  const w = world({ accounts: [N], rows: [nT, a], now: at(2026, 10, 30, 12) });
  check(`${label} balance`, w.balance("n"), 0);
  check(`${label} available`, w.available("n"), 480000);
  checkBill(`${label} Nov bill`, w.bill("n", 2026, 10), { tbd: true });
}
{
  const w = world({ accounts: [N], rows: [nT, nA], overrides: [ovr("n", 2026, 11, 0)], now: dec10 });
  check("9b balance", w.balance("n"), 0);
  check("9b available", w.available("n"), 480000);
  checkBill("9b Dec bill", w.bill("n", 2026, 11), { estimate: 0, amount: 0, isPaid: true });
}
{
  const nDec = ovr("n", 2026, 11, 10000);
  const c = world({ accounts: [N], rows: [nT, nA], overrides: [nDec], now: dec10 });
  check("9c balance", c.balance("n"), 10000);
  check("9c available", c.available("n"), 470000);
  checkBill("9c Dec bill", c.bill("n", 2026, 11), { estimate: 0, amount: 10000, paid: 0, remaining: 10000 });

  const rows = [nT, nA, txn("p", "n", "transfer", -10000, at(2026, 11, 29))];
  const d = world({ accounts: [N], rows, overrides: [nDec], now: at(2026, 11, 30, 12) });
  check("9d balance", d.balance("n"), 0);
  check("9d available", d.available("n"), 480000);
  checkBill("9d Dec bill", d.bill("n", 2026, 11), { isPaid: true, paid: 10000 });
}

// ---------- 10: Pay bill routing (TBD vs paid real bill, due day included) ----------
{
  const w = world({ accounts: [EW], rows: [ewO, ewT1], now: at(2026, 10, 29, 9) });
  checkBill("10a dueBillFor", w.due("ew"), { ym: [2026, 10], tbd: true });
  check("10a payBillTarget", ym(w.target("ew")), [2026, 10]);
}
{
  const w = world({ accounts: [EW], rows: [ewO, ewT1], now: at(2026, 10, 30, 9) });
  checkBill("10b dueBillFor", w.due("ew"), { ym: [2026, 11], tbd: true });
  check("10b payBillTarget", ym(w.target("ew")), [2026, 11]);
}
{
  const rows = [ewO, ewT1, txn("c", "ew", "payment", 2000, at(2026, 10, 10))];
  const w = world({ accounts: [EW], rows, now: at(2026, 10, 29, 9) });
  checkBill("10c dueBillFor", w.due("ew"), { ym: [2026, 10], tbd: true });
  checkBill("10c Dec bill", w.bill("ew", 2026, 11), { remaining: 2000 });
  check("10c payBillTarget", ym(w.target("ew")), [2026, 10]);
}
{
  const w = world({ accounts: [EW], rows: ewRows, overrides: [ewNov], now: at(2026, 10, 29, 12) });
  checkBill("10d dueBillFor", w.due("ew"), { ym: [2026, 10], amount: 15427, isPaid: true });
  checkBill("10d Dec bill", w.bill("ew", 2026, 11), { tbd: true });
  check("10d payBillTarget", ym(w.target("ew")), null);
}
{
  const w = world({ accounts: [EW], rows: [ewO, ewT1], overrides: [ewNov], now: at(2026, 10, 30, 9) });
  checkBill("10e Nov bill", w.bill("ew", 2026, 10), { estimate: 0, amount: 15427, paid: 0, remaining: 15427, isPaid: false });
  checkBill("10e dueBillFor", w.due("ew"), {
    ym: [2026, 11],
    estimate: 15427,
    amount: 15427,
    paid: 0,
    remaining: 15427,
    isEstimate: true,
    isPaid: false,
    tbd: false,
  });
  check("10e payBillTarget", ym(w.target("ew")), [2026, 10]);
}
{
  const w = world({ accounts: [EW], rows: [...ewRows, ewC2], overrides: [ewNov], now: at(2026, 10, 29, 12) });
  checkBill("10f dueBillFor", w.due("ew"), { ym: [2026, 10], amount: 15427, isPaid: true });
  checkBill("10f Dec bill", w.bill("ew", 2026, 11), { estimate: 500, amount: 500, paid: 0, remaining: 500, isEstimate: true, isPaid: false });
  check("10f payBillTarget", ym(w.target("ew")), [2026, 11]);
}

// ---------- 11: same-instant tie (a charge stamped at the cut-off end) ----------
{
  // `zk` sorts after `unlogged:` alphabetically, so only a kind tie-break puts the real row first.
  const rows = [
    txn("zk", "t", "payment", 4000, dayjs(new Date(2026, 10, 5)).endOf("day").toDate()),
    txn("p", "t", "transfer", -4000, at(2026, 10, 20)),
  ];
  const w = world({ accounts: [T], rows, overrides: [ovr("t", 2026, 10, 10000)], now: at(2026, 10, 25, 12) });
  check("11 balance", w.balance("t"), 6000);
  check("11 available", w.available("t"), 94000);
  checkBill("11 Nov bill", w.bill("t", 2026, 10), { estimate: 4000, amount: 10000, paid: 4000, remaining: 6000 });
  checkBill("11 Dec bill", w.bill("t", 2026, 11), { estimate: 6000, amount: 6000, paid: 0, remaining: 6000, isEstimate: true });
  check("11 ledger order", w.shape("t"), [["zk", 4000], ["unlogged:2026-10", 6000], ["p", -4000]]);
  check("11 unsettled", w.unsettled("t"), new Set());
}

// ---------- 12: cardLedger rules the oracle rows don't reach (design § cardLedger algorithm, steps 2, 5, 6) ----------
{
  // An unflagged upward adjust first undoes the adjust-payment before it, so it is not absorbed.
  const rows = [
    txn("d", "t", "adjust", -5000, at(2026, 10, 10)),
    txn("u", "t", "adjust", 5000, at(2026, 10, 12)),
  ];
  const w = world({ accounts: [T], rows, overrides: [ovr("t", 2026, 10, 15000)], now: at(2026, 10, 25, 12) });
  check("12a undo before cover: balance", w.balance("t"), 15000);
  check("12a undo before cover: ledger u", w.ledger("t").find((r) => r.id === "u")?.amount, 5000);
}
{
  // A statement closing with a shortfall resets the undo window: November's adjust-payment can't be undone against December.
  const rows = [
    txn("d", "t", "adjust", -3000, at(2026, 10, 10)),
    txn("u", "t", "adjust", 3000, at(2026, 11, 8)),
  ];
  const overrides = [ovr("t", 2026, 10, 10000), ovr("t", 2026, 11, 8000)];
  const w = world({ accounts: [T], rows, overrides, now: dec10 });
  check("12b window resets at a shortfall: balance", w.balance("t"), 8000);
  check("12b window resets at a shortfall: ledger u", w.ledger("t").find((r) => r.id === "u")?.amount, 0);
}
{
  // Two legacy adjusts against one statement: the first uses up what's outstanding, so the second only covers the rest.
  const rows = [
    txn("u1", "t", "adjust", 6000, at(2026, 10, 10)),
    txn("u2", "t", "adjust", 6000, at(2026, 10, 12)),
  ];
  const w = world({ accounts: [T], rows, overrides: [ovr("t", 2026, 10, 10000)], now: at(2026, 10, 25, 12) });
  check("12c outstanding shrinks: balance", w.balance("t"), 12000);
  check("12c outstanding shrinks: ledger", w.shape("t"), [["unlogged:2026-10", 10000], ["u1", 0], ["u2", 2000]]);
}
{
  // Only statements inside the card's active period count: due on or before archiving, cut-off from the creation month.
  const archived = acct("arch", { creditLimit: 100000, archivedAt: at(2026, 10, 15).toISOString() });
  const rows = [txn("c", "arch", "payment", 2000, at(2026, 9, 20))];
  const overrides = [ovr("arch", 2026, 9, 3000), ovr("arch", 2026, 10, 10000)];
  const w = world({ accounts: [archived], rows, overrides, now: at(2026, 10, 25, 12) });
  check("12d archived card: balance", w.balance("arch"), 5000);
  check("12d archived card: Oct unlogged kept", w.unlogged("arch", "2026-9")?.amount, 3000);
  check("12d archived card: Nov (due after archiving) dropped", w.unlogged("arch", "2026-10"), null);

  const late = acct("late", { creditLimit: 100000, createdAt: at(2026, 11, 1, 9).toISOString() });
  const v = world({ accounts: [late], rows: [], overrides: [ovr("late", 2026, 10, 10000)], now: dec10 });
  check("12e created after the cut-off: balance", v.balance("late"), 0);
  check("12e created after the cut-off: no unlogged row", v.unlogged("late", "2026-10"), null);
}

// ---------- 13: a statement paid from the bill sheet before its cut-off (design § Round 3, rows 13a–13m) ----------
// 13a–13j are the design's oracle rows; 13a-2 and 13k–13m are check-only rows derived from the same round-3 rules.
// A bill-sheet payment carries the bill it pays as cycleYear/cycleMonth (due month, 0-based); a Transfer payment carries none.
const W = acct("w");
const wJan = ovr("w", 2027, 0, 15427);
const janTag = { cycleYear: 2027, cycleMonth: 0 };
const dec31 = (h) => at(2026, 11, 31, h);
const jan = (d, h) => at(2027, 0, d, h);
const janPaid = { estimate: 0, amount: 15427, paid: 15427, remaining: 0, isPaid: true };
const janOpen = { estimate: 0, amount: 15427, paid: 0, remaining: 15427 };
const wP = txn("p", "w", "transfer", -15427, dec31(12), janTag);
const wC = txn("c", "w", "payment", 2000, jan(3, 10));
// Checks every column of a W row at one moment; `expected` holds only the columns the oracle states.
const checkW = (label, w, e) => {
  if ("balance" in e) {
    check(`${label} balance`, w.balance("w"), e.balance);
  }
  if ("available" in e) {
    check(`${label} available`, w.available("w"), e.available);
  }
  if ("owed" in e) {
    check(`${label} netWorth.owed`, w.owed(), e.owed);
  }
  for (const [name, [year, month], bill] of e.bills ?? []) {
    checkBill(`${label} ${name} bill`, w.bill("w", year, month), bill);
  }
  if ("shape" in e) {
    check(`${label} ledger`, w.shape("w"), e.shape);
  }
  if ("unsettled" in e) {
    check(`${label} unsettled`, w.unsettled("w"), new Set(e.unsettled));
  }
  if ("due" in e) {
    check(`${label} dueBillFor`, ym(w.due("w")), e.due);
  }
  if ("target" in e) {
    check(`${label} payBillTarget`, ym(w.target("w")), e.target);
  }
};
{
  const w = world({ accounts: [W], rows: [], now: dec31(11) });
  checkW("13a-0", w, {
    balance: 0,
    available: 480000,
    bills: [["Jan", [2027, 0], { estimate: 0, tbd: true }]],
    shape: [],
    unsettled: [],
    due: [2027, 0],
  });
  checkBill("13a-0 payBillTarget", w.target("w"), { ym: [2027, 0], tbd: true });
}
{
  const w = world({ accounts: [W], rows: [], overrides: [wJan], now: dec31(11) });
  checkW("13a-1", w, {
    balance: 15427,
    available: 464573,
    bills: [
      ["Jan", [2027, 0], { ...janOpen, isPaid: false, tbd: false }],
      ["Feb", [2027, 1], { estimate: 15427, amount: 15427, paid: 0, remaining: 15427 }],
    ],
    shape: [["unlogged:2027-0", 15427]],
    unsettled: [],
    due: [2027, 0],
    target: [2027, 0],
  });
  check("13a-1 unlogged:2027-0 row", w.unlogged("w", "2027-0"), { amount: 15427, createdAt: cutoffEnd(2027, 0, 5) });
}
{
  const w = world({ accounts: [W], rows: [wP], overrides: [wJan], now: dec31(13) });
  checkW("13a", w, {
    balance: 0,
    owed: 0,
    available: 480000,
    bills: [
      ["Dec", [2026, 11], { tbd: true }],
      ["Jan", [2027, 0], janPaid],
      ["Feb", [2027, 1], { tbd: true }],
    ],
    shape: [["p", -15427], ["unlogged:2027-0", 15427]],
    unsettled: [],
    due: [2027, 0],
    target: null,
  });
}
{
  const w = world({ accounts: [W], rows: [wP], overrides: [wJan], now: jan(10, 12) });
  checkW("13b", w, {
    balance: 0,
    available: 480000,
    bills: [
      ["Jan", [2027, 0], janPaid],
      ["Feb", [2027, 1], { tbd: true }],
    ],
    shape: [["p", -15427], ["unlogged:2027-0", 15427]],
    unsettled: [],
    due: [2027, 0],
    target: null,
  });
}
for (const [when, now] of [["Jan 4", jan(4, 12)], ["Jan 10", jan(10, 12)]]) {
  const w = world({ accounts: [W], rows: [wP, wC], overrides: [wJan], now });
  checkW(`13c-i@${when}`, w, {
    balance: 0,
    available: 480000,
    bills: [
      ["Jan", [2027, 0], { ...janPaid, estimate: 2000 }],
      ["Feb", [2027, 1], { tbd: true }],
    ],
    shape: [["p", -15427], ["c", 2000], ["unlogged:2027-0", 13427]],
    unsettled: [],
    target: null,
  });
}
{
  const rows = [wP, wC, txn("c2", "w", "payment", 1000, jan(8, 10))];
  const w = world({ accounts: [W], rows, overrides: [wJan], now: jan(10, 12) });
  checkW("13c-ii", w, {
    balance: 1000,
    available: 479000,
    bills: [
      ["Jan", [2027, 0], { ...janPaid, estimate: 2000 }],
      ["Feb", [2027, 1], { estimate: 1000, amount: 1000, paid: 0, remaining: 1000, isEstimate: true }],
    ],
    shape: [["p", -15427], ["c", 2000], ["unlogged:2027-0", 13427], ["c2", 1000]],
    unsettled: ["c2"],
    due: [2027, 0],
    target: [2027, 1],
  });
}
{
  const rows = [wP, txn("c3", "w", "payment", 20000, jan(3, 10))];
  const w = world({ accounts: [W], rows, overrides: [wJan], now: jan(10, 12) });
  checkW("13c-iii", w, {
    balance: 4573,
    available: 475427,
    bills: [
      ["Jan", [2027, 0], { ...janPaid, estimate: 20000 }],
      ["Feb", [2027, 1], { estimate: 4573, amount: 4573, paid: 0, remaining: 4573 }],
    ],
    shape: [["p", -15427], ["c3", 20000]],
    unsettled: ["c3"],
    target: [2027, 1],
  });
}
{
  // The issue's own card on Nov 30: after due day 29, before the Dec 5 cut-off (the 10b fixture).
  const ewDec = ovr("ew", 2026, 11, 15427);
  const ewBill = (w, label, name, y, m, expected) => checkBill(`${label} ${name} bill`, w.bill("ew", y, m), expected);
  const now = at(2026, 10, 30, 12);

  const zero = world({ accounts: [EW], rows: [ewO, ewT1], now });
  check("13d-0 balance", zero.balance("ew"), 0);
  check("13d-0 available", zero.available("ew"), 480000);
  ewBill(zero, "13d-0", "Nov", 2026, 10, { tbd: true });
  ewBill(zero, "13d-0", "Dec", 2026, 11, { tbd: true });
  check("13d-0 ledger", zero.shape("ew"), [["o", 15426.95], ["t1", -15426.95]]);
  check("13d-0 unsettled", zero.unsettled("ew"), new Set());
  check("13d-0 dueBillFor", ym(zero.due("ew")), [2026, 11]);
  checkBill("13d-0 payBillTarget", zero.target("ew"), { ym: [2026, 11], tbd: true, estimate: 0 });

  const typed = world({ accounts: [EW], rows: [ewO, ewT1], overrides: [ewDec], now });
  check("13d-1 balance", typed.balance("ew"), 15427);
  check("13d-1 available", typed.available("ew"), 464573);
  ewBill(typed, "13d-1", "Dec", 2026, 11, { estimate: 0, amount: 15427, paid: 0, remaining: 15427 });
  ewBill(typed, "13d-1", "Jan", 2027, 0, { estimate: 15427, amount: 15427, paid: 0, remaining: 15427 });
  check("13d-1 ledger", typed.shape("ew"), [["o", 15426.95], ["t1", -15426.95], ["unlogged:2026-11", 15427]]);
  check("13d-1 payBillTarget", ym(typed.target("ew")), [2026, 11]);

  const q = txn("q", "ew", "transfer", -15427, at(2026, 10, 30, 12, 30), { cycleYear: 2026, cycleMonth: 11 });
  for (const [when, at13d] of [["Nov 30", at(2026, 10, 30, 13)], ["Dec 10", dec10]]) {
    const w = world({ accounts: [EW], rows: [ewO, ewT1, q], overrides: [ewDec], now: at13d });
    const label = `13d@${when}`;
    check(`${label} balance`, w.balance("ew"), 0);
    check(`${label} available`, w.available("ew"), 480000);
    check(`${label} netWorth.owed`, w.owed(), 0);
    ewBill(w, label, "Nov", 2026, 10, { tbd: true });
    ewBill(w, label, "Dec", 2026, 11, { estimate: 0, amount: 15427, paid: 15427, remaining: 0, isPaid: true });
    ewBill(w, label, "Jan", 2027, 0, { tbd: true });
    check(`${label} ledger`, w.shape("ew"), [["o", 15426.95], ["t1", -15426.95], ["q", -15427], ["unlogged:2026-11", 15427]]);
    check(`${label} unsettled`, w.unsettled("ew"), new Set());
    check(`${label} dueBillFor`, ym(w.due("ew")), [2026, 11]);
    check(`${label} payBillTarget`, ym(w.target("ew")), null);
  }
}
const wP5 = txn("p5", "w", "transfer", -5000, dec31(12), janTag);
for (const [when, now] of [["Dec 31", dec31(13)], ["Jan 10", jan(10, 9)]]) {
  const w = world({ accounts: [W], rows: [wP5], overrides: [wJan], now });
  checkW(`13e-i@${when}`, w, {
    balance: 10427,
    available: 469573,
    bills: [
      ["Jan", [2027, 0], { estimate: 0, amount: 15427, paid: 5000, remaining: 10427, isPaid: false }],
      ["Feb", [2027, 1], { estimate: 10427, amount: 10427, paid: 0, remaining: 10427 }],
    ],
    shape: [["p5", -5000], ["unlogged:2027-0", 15427]],
    unsettled: [],
    target: [2027, 0],
  });
}
{
  const rows = [wP5, txn("p6", "w", "transfer", -10427, jan(10, 10), janTag)];
  const w = world({ accounts: [W], rows, overrides: [wJan], now: jan(10, 11) });
  checkW("13e-ii", w, {
    balance: 0,
    available: 480000,
    bills: [
      ["Jan", [2027, 0], janPaid],
      ["Feb", [2027, 1], { tbd: true }],
    ],
    shape: [["p5", -5000], ["unlogged:2027-0", 15427], ["p6", -10427]],
    unsettled: [],
    target: null,
  });
}
{
  // A tag on a payment after its own cut-off changes nothing: row 1 and the due-day routing of 10a / 10d stand.
  const t2Tagged = { ...ewT2, cycleYear: 2026, cycleMonth: 10 };
  const shape = [["o", 15426.95], ["t1", -15426.95], ["unlogged:2026-10", 15427], ["t2", -15427]];
  const nov30 = world({ accounts: [EW], rows: [ewO, ewT1, t2Tagged], overrides: [ewNov], now: at(2026, 10, 30, 12) });
  check("13f@Nov 30 balance", nov30.balance("ew"), 0);
  check("13f@Nov 30 available", nov30.available("ew"), 480000);
  checkBill("13f@Nov 30 Nov bill", nov30.bill("ew", 2026, 10), { estimate: 0, amount: 15427, paid: 15427, remaining: 0 });
  checkBill("13f@Nov 30 Dec bill", nov30.bill("ew", 2026, 11), { tbd: true });
  check("13f@Nov 30 ledger", nov30.shape("ew"), shape);
  check("13f@Nov 30 unsettled", nov30.unsettled("ew"), new Set());
  checkBill("13f@Nov 30 payBillTarget", nov30.target("ew"), { ym: [2026, 11], tbd: true });

  const nov29 = world({ accounts: [EW], rows: [ewO, ewT1, t2Tagged], overrides: [ewNov], now: at(2026, 10, 29, 12) });
  check("13f@Nov 29 dueBillFor", ym(nov29.due("ew")), [2026, 10]);
  check("13f@Nov 29 payBillTarget", ym(nov29.target("ew")), null);

  const untyped = world({ accounts: [EW], rows: [ewO, ewT1], now: at(2026, 10, 29, 9) });
  checkBill("13f@Nov 29 09:00 no t2, untyped payBillTarget", untyped.target("ew"), { ym: [2026, 10], tbd: true });
}
// 13g: the same payment from the Transfer screen (untagged); 13h: tagged but dated outside Jan's cycle. Both stay round-2 behaviour.
for (const [label, p] of [
  ["13g", { ...wP, cycleYear: null, cycleMonth: null }],
  ["13h", txn("p", "w", "transfer", -15427, at(2026, 11, 1, 12), janTag)],
]) {
  const w = world({ accounts: [W], rows: [p], overrides: [wJan], now: dec31(13) });
  checkW(label, w, {
    balance: 15427,
    available: 464573,
    bills: [["Jan", [2027, 0], janOpen]],
    shape: [["p", -15427], ["unlogged:2027-0", 30854]],
    unsettled: [],
    target: [2027, 0],
  });
}
{
  const w = world({ accounts: [W], rows: [wP, wC], now: jan(10, 12) });
  checkW("13i", w, {
    balance: -13427,
    available: 493427,
    bills: [["Jan", [2027, 0], { estimate: 2000, amount: 2000, paid: 2000, remaining: 0, isPaid: true, tbd: false }]],
    shape: [["p", -15427], ["c", 2000]],
    unsettled: [],
    target: null,
  });
}
{
  // Paid from the sheet on the cut-off day: stamped at the same instant as the unlogged row, real row first.
  const p = txn("p", "w", "transfer", -15427, dayjs(new Date(2027, 0, 5)).endOf("day").toDate(), janTag);
  const w = world({ accounts: [W], rows: [p], overrides: [wJan], now: jan(6, 9) });
  checkW("13j", w, {
    balance: 0,
    available: 480000,
    bills: [["Jan", [2027, 0], janPaid]],
    shape: [["p", -15427], ["unlogged:2027-0", 15427]],
    unsettled: [],
    target: null,
  });
}

{
  // 13a-2: the bill counts an early payment as paid only once `now` reaches it; the ledger ignores `now`.
  const shape = [["p", -15427], ["unlogged:2027-0", 15427]];
  const before = world({ accounts: [W], rows: [wP], overrides: [wJan], now: dec31(11) });
  checkW("13a-2@11:00", before, {
    balance: 0,
    available: 480000,
    bills: [["Jan", [2027, 0], { ...janOpen, isPaid: false }]],
    shape,
    target: [2027, 0],
  });
  const reached = world({ accounts: [W], rows: [wP], overrides: [wJan], now: dec31(12) });
  checkW("13a-2@12:00", reached, { balance: 0, bills: [["Jan", [2027, 0], janPaid]], shape, target: null });
}
{
  // 13k: two early payments held for one statement; the overpayment stays a credit once it closes.
  const rows = [
    txn("p1", "w", "transfer", -5000, dec31(12), janTag),
    txn("p2", "w", "transfer", -12000, jan(2, 10), janTag),
  ];
  const w = world({ accounts: [W], rows, overrides: [wJan], now: jan(10, 12) });
  checkW("13k", w, {
    balance: -1573,
    available: 481573,
    bills: [
      ["Jan", [2027, 0], janPaid],
      ["Feb", [2027, 1], { tbd: true }],
    ],
    shape: [["p1", -5000], ["p2", -12000], ["unlogged:2027-0", 15427]],
    unsettled: [],
    target: null,
  });
}
{
  // 13l: a tagged payment for a bill with no typed amount: nothing is held, and the bill still counts it as paid.
  const rows = [wP, txn("c", "w", "payment", 20000, jan(3, 10))];
  const w = world({ accounts: [W], rows, now: jan(10, 12) });
  checkW("13l", w, {
    balance: 4573,
    available: 475427,
    bills: [
      ["Jan", [2027, 0], { estimate: 20000, amount: 20000, paid: 15427, remaining: 4573, isPaid: false, isEstimate: true }],
      ["Feb", [2027, 1], { estimate: 4573, amount: 4573, paid: 0, remaining: 4573 }],
    ],
    shape: [["p", -15427], ["c", 20000]],
    unsettled: ["c"],
    target: [2027, 0],
  });
}
{
  // 13m: statementDay >= dueDay, so the Feb bill's cut-off is Jan 25 and its cycle is Dec 26 – Jan 25.
  const G = acct("g", { statementDay: 25, dueDay: 10 });
  const gFeb = ovr("g", 2027, 1, 10000);
  const febTag = { cycleYear: 2027, cycleMonth: 1 };
  const now = jan(12, 12);
  const gCheck = (label, w, e) => {
    check(`${label} balance`, w.balance("g"), e.balance);
    check(`${label} available`, w.available("g"), e.available);
    checkBill(`${label} Feb bill`, w.bill("g", 2027, 1), e.feb);
    check(`${label} ledger`, w.shape("g"), e.shape);
    check(`${label} unsettled`, w.unsettled("g"), new Set());
    check(`${label} payBillTarget`, ym(w.target("g")), e.target);
  };
  const inside = txn("p", "g", "transfer", -10000, jan(10, 12), febTag);
  gCheck("13m inside the cycle", world({ accounts: [G], rows: [inside], overrides: [gFeb], now }), {
    balance: 0,
    available: 480000,
    feb: { estimate: 0, amount: 10000, paid: 10000, remaining: 0, isPaid: true },
    shape: [["p", -10000], ["unlogged:2027-1", 10000]],
    target: null,
  });
  const outside = txn("p", "g", "transfer", -10000, at(2026, 11, 20, 12), febTag);
  gCheck("13m before the cycle", world({ accounts: [G], rows: [outside], overrides: [gFeb], now }), {
    balance: 10000,
    available: 470000,
    feb: { estimate: 0, amount: 10000, paid: 0, remaining: 10000, isPaid: false },
    shape: [["p", -10000], ["unlogged:2027-1", 20000]],
    target: [2027, 1],
  });
}

// ---------- 14: a flagged Adjust balance inside a typed statement's own cycle (design § Round 4, rows 14a–14q) ----------
// 14a–14j are the design's oracle rows; 14k–14q are check-only rows derived from the same round-4 rules (h20-r3, h18-r5).
// Adjust balance the way adjustBalance does: a flagged row for `target − derived balance`, or no row when that is 0.
const adjustTo = (label, { rows, overrides }, id, target, when, delta) => {
  const before = world({ accounts: [W], rows, overrides, now: when });
  const amount = round(target - before.balance("w"), 2);
  check(`${label} delta`, amount, delta);
  return amount === 0 ? rows : [...rows, txn(id, "w", "adjust", amount, when, flagged)];
};
const jan10 = jan(10, 12);
{
  const rows = adjustTo("14a", { rows: [wP], overrides: [wJan] }, "b1", 500, dec31(13), 500);
  const shape = [["p", -15427], ["b1", 500], ["unlogged:2027-0", 15427]];
  for (const [label, now, target] of [["14a@Dec 31", dec31(14), null], ["14a@Jan 10", jan10, [2027, 1]]]) {
    checkW(label, world({ accounts: [W], rows, overrides: [wJan], now }), {
      balance: 500,
      available: 479500,
      owed: 500,
      bills: [
        ["Dec", [2026, 11], { tbd: true }],
        ["Jan", [2027, 0], { estimate: 500, amount: 15427, paid: 15427, remaining: 0, isPaid: true }],
        ["Feb", [2027, 1], { estimate: 500, amount: 500, paid: 0, remaining: 500 }],
      ],
      shape,
      unsettled: [],
      target,
    });
  }

  const after = adjustTo("14a-ii", { rows, overrides: [wJan] }, "b2", 0, dec31(15), -500);
  for (const [label, now] of [["14a-ii@Dec 31", dec31(16)], ["14a-ii@Jan 10", jan10]]) {
    checkW(label, world({ accounts: [W], rows: after, overrides: [wJan], now }), {
      balance: 0,
      available: 480000,
      bills: [
        ["Jan", [2027, 0], { estimate: 0, amount: 15427, paid: 15427, remaining: 0, isPaid: true }],
        ["Feb", [2027, 1], { tbd: true }],
      ],
      shape: [["p", -15427], ["b1", 500], ["b2", -500], ["unlogged:2027-0", 15427]],
      unsettled: [],
      target: null,
    });
  }

  // "Use estimate" clears Jan; the 14a Estimate row read 500.
  checkW("14a-iii", world({ accounts: [W], rows, now: dec31(14) }), {
    balance: -14927,
    available: 494927,
    bills: [["Jan", [2027, 0], { estimate: 500, amount: 500, paid: 500, remaining: 0, isPaid: true }]],
    shape: [["p", -15427], ["b1", 500]],
    target: null,
  });
}
{
  const rows = adjustTo("14b", { rows: [], overrides: [wJan] }, "b", 15927, dec31(13), 500);
  for (const [label, now] of [["14b@Dec 31", dec31(14)], ["14b@Jan 10", jan10]]) {
    checkW(label, world({ accounts: [W], rows, overrides: [wJan], now }), {
      balance: 15927,
      available: 464073,
      bills: [
        ["Jan", [2027, 0], { estimate: 500, amount: 15427, paid: 0, remaining: 15427 }],
        ["Feb", [2027, 1], { estimate: 15927, amount: 15927, paid: 0, remaining: 15927 }],
      ],
      shape: [["b", 500], ["unlogged:2027-0", 15427]],
      unsettled: ["b"],
      target: [2027, 0],
    });
  }
  checkW("14b-ii", world({ accounts: [W], rows, now: dec31(14) }), {
    balance: 500,
    available: 479500,
    bills: [["Jan", [2027, 0], { estimate: 500, amount: 500, paid: 0, remaining: 500 }]],
    shape: [["b", 500]],
    target: [2027, 0],
  });
}
{
  // 14c: rows 9a–9d with the adjust `nA` flagged (adjust the credit to 0, then type the next statement).
  const rows = [nT, { ...nA, ...flagged }];
  const nDec = ovr("n", 2026, 11, 10000);
  const a = world({ accounts: [N], rows, now: at(2026, 10, 30, 12) });
  check("14c 9a balance", a.balance("n"), 0);
  check("14c 9a available", a.available("n"), 480000);

  const b = world({ accounts: [N], rows, overrides: [ovr("n", 2026, 11, 0)], now: dec10 });
  check("14c 9b balance", b.balance("n"), 0);
  checkBill("14c 9b Dec bill", b.bill("n", 2026, 11), { estimate: 0, amount: 0, isPaid: true });

  const c = world({ accounts: [N], rows, overrides: [nDec], now: dec10 });
  check("14c 9c balance", c.balance("n"), 10000);
  check("14c 9c available", c.available("n"), 470000);
  checkBill("14c 9c Dec bill", c.bill("n", 2026, 11), { estimate: 0, amount: 10000, paid: 0, remaining: 10000 });
  checkBill("14c 9c Jan bill", c.bill("n", 2027, 0), { estimate: 10000, isEstimate: true });
  check("14c 9c ledger", c.shape("n"), [["t", -15427], ["a", 15427], ["unlogged:2026-11", 10000]]);
  check("14c 9c unsettled", c.unsettled("n"), new Set());
  check("14c 9c payBillTarget", ym(c.target("n")), [2026, 11]);

  const paid = [...rows, txn("p", "n", "transfer", -10000, at(2026, 11, 29))];
  const d = world({ accounts: [N], rows: paid, overrides: [nDec], now: at(2026, 11, 30, 12) });
  check("14c 9d balance", d.balance("n"), 0);
  check("14c 9d available", d.available("n"), 480000);
  checkBill("14c 9d Dec bill", d.bill("n", 2026, 11), { estimate: 0, amount: 10000, paid: 10000, remaining: 0, isPaid: true });
}
{
  const rows = adjustTo("14d", { rows: [], overrides: [wJan] }, "d", 10000, dec31(13), -5427);
  for (const [label, now] of [["14d@Dec 31", dec31(14)], ["14d@Jan 10", jan10]]) {
    checkW(label, world({ accounts: [W], rows, overrides: [wJan], now }), {
      balance: 10000,
      available: 470000,
      bills: [
        ["Jan", [2027, 0], { estimate: 0, amount: 15427, paid: 5427, remaining: 10000, isPaid: false }],
        ["Feb", [2027, 1], { estimate: 10000, amount: 10000, paid: 0, remaining: 10000 }],
      ],
      shape: [["d", -5427], ["unlogged:2027-0", 15427]],
      unsettled: [],
      target: [2027, 0],
    });
  }

  // 14d-ii: pay the rest from the bill sheet.
  const paid = [...rows, txn("q", "w", "transfer", -10000, dec31(15), janTag)];
  for (const [label, now] of [["14d-ii@Dec 31", dec31(16)], ["14d-ii@Jan 10", jan10]]) {
    checkW(label, world({ accounts: [W], rows: paid, overrides: [wJan], now }), {
      balance: 0,
      available: 480000,
      bills: [
        ["Jan", [2027, 0], { estimate: 0, amount: 15427, paid: 15427, remaining: 0, isPaid: true }],
        ["Feb", [2027, 1], { tbd: true }],
      ],
      shape: [["d", -5427], ["q", -10000], ["unlogged:2027-0", 15427]],
      unsettled: [],
      target: null,
    });
  }

  // 14d-iii: "Use estimate" clears Jan; the 14d Estimate row read 0.
  checkW("14d-iii", world({ accounts: [W], rows, now: dec31(14) }), {
    balance: -5427,
    available: 485427,
    bills: [["Jan", [2027, 0], { tbd: true }]],
    shape: [["d", -5427]],
    target: [2027, 0],
  });
}
{
  // 14e: a fee adjusted in before the bank's statement (which includes it) is typed; the accepted cost of rule (f).
  const c = txn("c", "w", "payment", 2000, at(2026, 11, 20));
  const f = txn("f", "w", "adjust", 500, at(2026, 11, 21), flagged);
  const jan2500 = ovr("w", 2027, 0, 2500);
  const now = jan(8, 12);
  check("14e before typing balance", world({ accounts: [W], rows: [c, f], now }).balance("w"), 2500);
  checkW("14e flagged", world({ accounts: [W], rows: [c, f], overrides: [jan2500], now }), {
    balance: 3000,
    available: 477000,
    bills: [
      ["Jan", [2027, 0], { estimate: 2500, amount: 2500, paid: 0, remaining: 2500 }],
      ["Feb", [2027, 1], { estimate: 3000, isEstimate: true }],
    ],
    shape: [["c", 2000], ["f", 500], ["unlogged:2027-0", 500]],
    unsettled: ["c", "f"],
    target: [2027, 0],
  });
  const unflagged = { ...f, isStatementAware: false };
  checkW("14e unflagged", world({ accounts: [W], rows: [c, unflagged], overrides: [jan2500], now }), { balance: 2500 });
}
{
  // 14f: an opening balance (addAccount writes it unflagged) stays on the legacy path.
  const opened = acct("w", { createdAt: dec31(9).toISOString() });
  const o = txn("o", "w", "adjust", 500, dec31(9));
  checkW("14f unflagged o", world({ accounts: [opened], rows: [o], overrides: [wJan], now: dec31(14) }), {
    balance: 15427,
    available: 464573,
    bills: [["Jan", [2027, 0], { estimate: 500, amount: 15427, paid: 0, remaining: 15427 }]],
    shape: [["o", 500], ["unlogged:2027-0", 14927]],
    unsettled: ["o"],
    target: [2027, 0],
  });
  const flaggedO = { ...o, ...flagged };
  checkW("14f flagged o", world({ accounts: [opened], rows: [flaggedO], overrides: [wJan], now: dec31(14) }), {
    balance: 15927,
  });
}
{
  // 14g: the dated FIFO marks `c` unsettled while the 1,000 owed is the adjust (accepted, D19).
  const b = txn("b", "w", "adjust", 1000, dec31(13), flagged);
  const c = txn("c", "w", "payment", 15000, jan(3, 10));
  checkW("14g", world({ accounts: [W], rows: [wP, b, c], overrides: [wJan], now: jan10 }), {
    balance: 1000,
    available: 479000,
    bills: [
      ["Jan", [2027, 0], { estimate: 16000, amount: 15427, paid: 15427, remaining: 0, isPaid: true }],
      ["Feb", [2027, 1], { estimate: 1000, amount: 1000, paid: 0, remaining: 1000 }],
    ],
    shape: [["p", -15427], ["b", 1000], ["c", 15000], ["unlogged:2027-0", 427]],
    unsettled: ["c"],
    target: [2027, 1],
  });
}
{
  // 14h: an untagged overpayment leaves a logged credit; the +500 fills it instead of sitting aside.
  const t = txn("t", "w", "transfer", -20000, dec31(12));
  const rows = adjustTo("14h", { rows: [t], overrides: [wJan] }, "b", 15927, dec31(13), 500);
  checkW("14h", world({ accounts: [W], rows, overrides: [wJan], now: dec31(14) }), {
    balance: 15427,
    available: 464573,
    bills: [["Jan", [2027, 0], { estimate: 0, amount: 15427, paid: 0, remaining: 15427 }]],
    shape: [["t", -20000], ["b", 500], ["unlogged:2027-0", 34927]],
    unsettled: [],
    target: [2027, 0],
  });
}
{
  // 14i: Feb typed a cycle ahead; the adjust sits in Jan's untyped cycle, so Feb's statement absorbs it (accepted, D17).
  const wFeb = ovr("w", 2027, 1, 15427);
  const rows = adjustTo("14i", { rows: [], overrides: [wFeb] }, "b", 15927, dec31(13), 500);
  checkW("14i", world({ accounts: [W], rows, overrides: [wFeb], now: dec31(14) }), {
    balance: 15427,
    available: 464573,
    bills: [
      ["Jan", [2027, 0], { estimate: 500, amount: 500, paid: 0, remaining: 500, isEstimate: true }],
      ["Feb", [2027, 1], { estimate: 500, amount: 15427, paid: 0, remaining: 15427 }],
    ],
    shape: [["b", 500], ["unlogged:2027-1", 14927]],
    unsettled: ["b"],
    target: [2027, 0],
  });
}
{
  // 14j: repeated Adjust balance converges on each target.
  let rows = [wP];
  const steps = [
    ["j1", 500, 13, 500],
    ["j2", 0, 14, -500],
    ["j3", 500, 15, 500],
    ["j4", 200, 16, -300],
  ];
  for (const [id, target, hour, delta] of steps) {
    const label = `14j → ${target}`;
    rows = adjustTo(label, { rows, overrides: [wJan] }, id, target, at(2026, 11, 31, hour, 30), delta);
    checkW(label, world({ accounts: [W], rows, overrides: [wJan], now: at(2026, 11, 31, hour + 1, 30) }), {
      balance: target,
      bills: [
        ["Jan", [2027, 0], { amount: 15427, paid: 15427, remaining: 0, isPaid: true }],
        ["Feb", [2027, 1], target === 0 ? { tbd: true } : { estimate: target }],
      ],
    });
  }
}
{
  // 14k: Jan and Feb both typed, a flagged +500 in Jan's cycle. Jan's close sets it aside, then resets `aside`,
  // so Feb's statement (its cycle comes after the adjust) counts the adjust like any logged row.
  const typed = [wJan, ovr("w", 2027, 1, 20000)];
  const rows = adjustTo("14k", { rows: [], overrides: typed }, "b", 20500, dec31(13), 500);
  checkW("14k", world({ accounts: [W], rows, overrides: typed, now: at(2027, 1, 10, 12) }), {
    balance: 20000,
    available: 460000,
    bills: [
      ["Jan", [2027, 0], { estimate: 500, amount: 15427, paid: 0, remaining: 15427 }],
      ["Feb", [2027, 1], { estimate: 15927, amount: 20000, paid: 0, remaining: 20000 }],
    ],
    shape: [["b", 500], ["unlogged:2027-0", 15427], ["unlogged:2027-1", 4073]],
    unsettled: ["b"],
    target: [2027, 1],
  });

  // 14k-ii: the same reset when Jan's close has no shortfall (the logged charge already meets the typed 1,000).
  const small = [ovr("w", 2027, 0, 1000), ovr("w", 2027, 1, 20000)];
  const c = txn("c", "w", "payment", 1000, at(2026, 11, 20));
  const withAdjust = adjustTo("14k-ii", { rows: [c], overrides: small }, "b", 20500, dec31(13), 500);
  checkW("14k-ii", world({ accounts: [W], rows: withAdjust, overrides: small, now: at(2027, 1, 10, 12) }), {
    balance: 20000,
    available: 460000,
    bills: [
      ["Jan", [2027, 0], { estimate: 1500, amount: 1000, paid: 0, remaining: 1000 }],
      ["Feb", [2027, 1], { estimate: 1500, amount: 20000, paid: 0, remaining: 20000 }],
    ],
    shape: [["c", 1000], ["b", 500], ["unlogged:2027-1", 18500]],
  });
}
{
  // 14l: a flagged adjust never feeds `outstanding`, so a later legacy (unflagged) +300 has nothing to cover
  // (only a merged backup import can produce this order).
  const typed = [ovr("w", 2027, 0, 1000)];
  const c = txn("c", "w", "payment", 1000, at(2026, 11, 20));
  const flaggedRows = adjustTo("14l", { rows: [c], overrides: typed }, "b", 1500, dec31(13), 500);
  const rows = [...flaggedRows, txn("l", "w", "adjust", 300, dec31(14))];
  checkW("14l", world({ accounts: [W], rows, overrides: typed, now: jan(3, 12) }), {
    balance: 1800,
    available: 478200,
    bills: [["Jan", [2027, 0], { estimate: 1800, amount: 1000, paid: 0, remaining: 1000 }]],
    shape: [["c", 1000], ["b", 500], ["l", 300]],
    unsettled: ["c", "b", "l"],
  });
}
{
  // 14m: after a downward aside, an upward adjust measures the credit against `running − aside`, which is 0 here,
  // so none of it counts toward the statement.
  const down = adjustTo("14m down", { rows: [wP], overrides: [wJan] }, "d", -500, dec31(13), -500);
  const rows = adjustTo("14m up", { rows: down, overrides: [wJan] }, "u", -200, dec31(14), 300);
  checkW("14m", world({ accounts: [W], rows, overrides: [wJan], now: dec31(15) }), {
    balance: -200,
    available: 480200,
    bills: [
      ["Jan", [2027, 0], { estimate: 0, amount: 15427, paid: 15427, remaining: 0, isPaid: true }],
      ["Feb", [2027, 1], { tbd: true }],
    ],
    shape: [["p", -15427], ["d", -500], ["u", 300], ["unlogged:2027-0", 15427]],
    unsettled: [],
    target: null,
  });
}
{
  // 14n: with no typed amount a flagged downward adjust is a plain row; the bill invents no adjust-payment.
  const c = txn("c", "w", "payment", 1000, at(2026, 11, 20));
  const rows = adjustTo("14n", { rows: [c], overrides: [] }, "d", 600, at(2026, 11, 21), -400);
  checkW("14n", world({ accounts: [W], rows, now: jan(2, 12) }), {
    balance: 600,
    available: 479400,
    bills: [["Jan", [2027, 0], { estimate: 600, amount: 600, paid: 0, remaining: 600, isEstimate: true }]],
    shape: [["c", 1000], ["d", -400]],
    target: [2027, 0],
  });
}
{
  // 14o: a flagged downward adjust in Jan's cycle pays Jan only once `now` reaches it; the ledger ignores `now`.
  const rows = adjustTo("14o", { rows: [], overrides: [wJan] }, "d", 14927, jan(4, 10), -500);
  const shape = [["d", -500], ["unlogged:2027-0", 15427]];
  checkW("14o@Dec 31", world({ accounts: [W], rows, overrides: [wJan], now: dec31(14) }), {
    balance: 14927,
    available: 465073,
    bills: [["Jan", [2027, 0], { estimate: 0, amount: 15427, paid: 0, remaining: 15427, isPaid: false }]],
    shape,
  });
  checkW("14o@Jan 4", world({ accounts: [W], rows, overrides: [wJan], now: jan(4, 12) }), {
    balance: 14927,
    bills: [["Jan", [2027, 0], { estimate: 0, amount: 15427, paid: 500, remaining: 14927, isPaid: false }]],
    shape,
  });
}
{
  // 14p: a legacy (unflagged) downward adjust in a typed bill's own cycle stays in its estimate and pays nothing.
  const rows = [txn("c", "w", "payment", 20000, at(2026, 11, 20)), txn("a", "w", "adjust", -500, dec31(13))];
  checkW("14p", world({ accounts: [W], rows, overrides: [wJan], now: dec31(14) }), {
    balance: 19500,
    available: 460500,
    bills: [["Jan", [2027, 0], { estimate: 19500, amount: 15427, paid: 0, remaining: 15427, isPaid: false }]],
    shape: [["c", 20000], ["a", -500]],
    unsettled: ["c"],
    target: [2027, 0],
  });
}
{
  // 14q: up then back down on a typed, unpaid Jan reads as paying 500 of it (accepted under D18: the #58 order rule).
  const up = adjustTo("14q up", { rows: [], overrides: [wJan] }, "b1", 15927, dec31(13), 500);
  const rows = adjustTo("14q down", { rows: up, overrides: [wJan] }, "b2", 15427, dec31(14), -500);
  checkW("14q", world({ accounts: [W], rows, overrides: [wJan], now: dec31(15) }), {
    balance: 15427,
    available: 464573,
    bills: [
      ["Jan", [2027, 0], { estimate: 0, amount: 15427, paid: 500, remaining: 14927, isPaid: false }],
      ["Feb", [2027, 1], { estimate: 15427, amount: 15427, paid: 0, remaining: 15427 }],
    ],
    shape: [["b1", 500], ["b2", -500], ["unlogged:2027-0", 15427]],
    target: [2027, 0],
  });

  // 14q-ii: down then back up reads Jan unpaid.
  const down = adjustTo("14q-ii down", { rows: [], overrides: [wJan] }, "b1", 14927, dec31(13), -500);
  const back = adjustTo("14q-ii up", { rows: down, overrides: [wJan] }, "b2", 15427, dec31(14), 500);
  checkW("14q-ii", world({ accounts: [W], rows: back, overrides: [wJan], now: dec31(15) }), {
    balance: 15427,
    bills: [["Jan", [2027, 0], { estimate: 0, amount: 15427, paid: 0, remaining: 15427, isPaid: false }]],
    shape: [["b1", -500], ["b2", 500], ["unlogged:2027-0", 15427]],
  });
}

// ---------- NA1: nextOccurrence pins the due day through `today` alone ----------
const ymd = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
check("NA1 due day itself", ymd(nextOccurrence(29, at(2026, 10, 29, 9))), "2026-11-29");
check("NA1 day after due", ymd(nextOccurrence(29, at(2026, 10, 30, 9))), "2026-12-29");
check("NA1 clamps to month end", ymd(nextOccurrence(31, new Date(2027, 1, 10))), "2027-2-28");

console.log(`card-balance-check: ${passed} passed, ${failures.length} failed`);
if (failures.length > 0) {
  console.log(`failed: ${failures.join(", ")}`);
  process.exit(1);
}
