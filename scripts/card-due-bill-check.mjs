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
const { dueBillFor } = await import("../utils/accounts/dueBillFor.ts");
const { payBillTarget } = await import("../utils/accounts/payBillTarget.ts");
const { isBillOverdue } = await import("../utils/accounts/isBillOverdue.ts");
const { billForPurchase, isBillTbd, openCardBills } = await import("../utils/cardBills.ts");
const { OVERDUE_LOOKBACK_MONTHS } = await import("../utils/computeDueBills.ts");
const { at, acct, txn, ovr, world } = await import("./card-world.mjs");

// A1: the card page's "Payment due" row and Pay bill target resolve the same oldest unpaid bill Home lists
// (docs/research/design/card-page-bills.md § "A1 selection rule (exact)"). Made-up data only.

let passed = 0;
const failures = [];
const attempt = (fn) => {
  try {
    return fn();
  } catch (error) {
    return `threw: ${error.message}`;
  }
};
const check = (id, actual, expected) => {
  const value = attempt(actual);
  try {
    assert.deepEqual(value, expected);
    passed++;
    console.log(`ok   ${id}`);
  } catch {
    failures.push(id);
    console.log(`FAIL ${id}: expected ${JSON.stringify(expected) ?? "undefined"}, got ${JSON.stringify(value) ?? "undefined"}`);
  }
};
const brief = (bill) => (bill ? { ym: [bill.year, bill.month], remaining: bill.remaining } : null);

// Every world lists an unrelated card with its own overdue bill first, so a missing account filter picks the wrong bill.
const X = acct("x", { statementDay: 5, dueDay: 20 });
const xRows = [txn("x1", "x", "payment", 1234, at(2026, 10, 2))];

const memoized = (getCardBills) => {
  const cache = new Map();
  return (year, month) => {
    const key = `${year}-${month}`;
    if (!cache.has(key)) {
      cache.set(key, getCardBills(year, month));
    }
    return cache.get(key);
  };
};
const scene = ({ accounts, rows, overrides = [], now }) => {
  const live = rows.filter((r) => !dayjs(r.createdAt).isAfter(now));
  const getCardBills = memoized(world({ accounts: [X, ...accounts], rows: [...xRows, ...live], overrides, now }).getCardBills);
  const account = (id) => accounts.find((a) => a.id === id);
  return {
    getCardBills,
    due: (id) => dueBillFor({ account: account(id), getCardBills, today: now }),
    target: (id) => payBillTarget({ account: account(id), getCardBills, today: now }),
  };
};

// ---------- C1 oracle: card 5/20, ₱8,000 on Dec 1, ₱2,000 on Jan 2, nothing paid ----------
const C = acct("c", { statementDay: 5, dueDay: 20 });
const c8 = txn("c8", "c", "payment", 8000, at(2026, 11, 1));
const c2 = txn("c2", "c", "payment", 2000, at(2027, 0, 2));
const c1 = (now, extra = []) => scene({ accounts: [C], rows: [c8, c2, ...extra], now });
{
  const s = c1(at(2027, 0, 5));
  check("C1 Jan 5 dueBillFor", () => brief(s.due("c")), { ym: [2026, 11], remaining: 8000 });
  check("C1 Jan 5 payBillTarget", () => brief(s.target("c")), { ym: [2026, 11], remaining: 8000 });
  check("C1 Jan 5 isBillOverdue(due)", () => isBillOverdue(s.due("c"), at(2027, 0, 5)), true);
}
for (const [label, now, expected] of [
  ["2 months back (Feb 10)", at(2027, 1, 10), { ym: [2026, 11], remaining: 8000 }],
  ["3 months back (Mar 10)", at(2027, 2, 10), { ym: [2026, 11], remaining: 8000 }],
  ["beyond the lookback (Apr 10)", at(2027, 3, 10), { ym: [2027, 0], remaining: 10000 }],
  ["beyond the lookback (May 10)", at(2027, 4, 10), { ym: [2027, 1], remaining: 10000 }],
]) {
  const s = c1(now);
  check(`lookback ${label} dueBillFor`, () => brief(s.due("c")), expected);
  check(`lookback ${label} payBillTarget`, () => brief(s.target("c")), expected);
}
{
  const noon = at(2026, 11, 20, 12);
  const s = c1(noon);
  check("due day noon dueBillFor", () => brief(s.due("c")), { ym: [2026, 11], remaining: 8000 });
  check("due day noon payBillTarget", () => brief(s.target("c")), { ym: [2026, 11], remaining: 8000 });
  check("due day noon isBillOverdue(due)", () => isBillOverdue(s.due("c"), noon), false);
  const after = at(2026, 11, 21, 0);
  check("day after due isBillOverdue(due)", () => isBillOverdue(c1(after).due("c"), after), true);
}

// ---------- shapes ----------
{
  const s = scene({ accounts: [C], rows: [txn("n3", "c", "payment", 3000, at(2026, 10, 2)), c8, c2], now: at(2027, 0, 5) });
  check("multiple overdue dueBillFor (oldest wins)", () => brief(s.due("c")), { ym: [2026, 10], remaining: 3000 });
  check("multiple overdue payBillTarget (oldest wins)", () => brief(s.target("c")), { ym: [2026, 10], remaining: 3000 });
}
{
  const s = c1(at(2027, 0, 5), [txn("p3", "c", "transfer", -3000, at(2026, 11, 10))]);
  check("partly paid overdue dueBillFor", () => {
    const due = s.due("c");
    return { ...brief(due), amount: due.amount, paid: due.paid };
  }, { ym: [2026, 11], remaining: 5000, amount: 8000, paid: 3000 });
  check("partly paid overdue payBillTarget", () => brief(s.target("c")), { ym: [2026, 11], remaining: 5000 });
}
{
  const paid = txn("p8", "c", "transfer", -8000, at(2026, 11, 10));
  const upcoming = txn("u5", "c", "payment", 500, at(2026, 11, 12));
  const withUpcoming = scene({ accounts: [C], rows: [c8, paid, upcoming], now: at(2026, 11, 15) });
  check("paid current + unpaid upcoming dueBillFor (10f)", () => {
    const due = withUpcoming.due("c");
    return { ...brief(due), isPaid: due.isPaid };
  }, { ym: [2026, 11], remaining: 0, isPaid: true });
  check("paid current + unpaid upcoming payBillTarget (10f)", () => brief(withUpcoming.target("c")), { ym: [2027, 0], remaining: 500 });
  const alone = scene({ accounts: [C], rows: [c8, paid], now: at(2026, 11, 15) });
  check("paid current, nothing upcoming payBillTarget (10d)", () => brief(alone.target("c")), null);
}
{
  const jan = txn("j2", "c", "payment", 2000, at(2026, 11, 12));
  const current = scene({ accounts: [C], rows: [jan], now: at(2026, 11, 20, 12) });
  check("current TBD dueBillFor", () => {
    const due = current.due("c");
    return { ym: [due.year, due.month], tbd: isBillTbd(due) };
  }, { ym: [2026, 11], tbd: true });
  check("current TBD payBillTarget (#195, next month unpaid)", () => {
    const target = current.target("c");
    return { ym: [target.year, target.month], tbd: isBillTbd(target) };
  }, { ym: [2026, 11], tbd: true });
  const pastDue = scene({ accounts: [C], rows: [jan], now: at(2026, 11, 21) });
  check("past-due TBD dueBillFor", () => brief(pastDue.due("c")), { ym: [2027, 0], remaining: 2000 });
  check("past-due TBD payBillTarget", () => brief(pastDue.target("c")), { ym: [2027, 0], remaining: 2000 });
}
{
  const archived = acct("a", { statementDay: 5, dueDay: 20, archivedAt: at(2027, 0, 15).toISOString() });
  const debit = acct("d", { type: "debit", statementDay: null, dueDay: null, creditLimit: null });
  const noStatement = acct("ns", { statementDay: null, dueDay: 20 });
  const rows = ["a", "d", "ns"].map((id) => txn(`${id}1`, id, "payment", 3000, at(2026, 10, 2)));
  const s = scene({ accounts: [archived, debit, noStatement], rows, now: at(2027, 0, 5) });
  for (const [label, id] of [["archived", "a"], ["debit", "d"], ["credit without statementDay (F11)", "ns"]]) {
    check(`${label} dueBillFor`, () => s.due(id) ?? null, null);
    check(`${label} payBillTarget`, () => s.target(id) ?? null, null);
  }
}

// ---------- sweep: every day Nov 1 2026 → Apr 30 2027, at 00:00 and 12:00, against Home ----------
const cardShapes = [
  [5, 20],
  [25, 10],
  [5, 29],
];
const dueMonthOf = (card, day) => {
  const due = dayjs(billForPurchase(card.statementDay, card.dueDay, day).dueDate);
  return [due.year(), due.month()];
};
const afterCutoff = (card, day) =>
  dayjs(billForPurchase(card.statementDay, card.dueDay, day).cutoff).add(1, "day").hour(10).toDate();
const ledgerShapes = {
  C1: () => ({ rows: [c8, c2] }),
  "typed override on the oldest": (card) => ({ rows: [c8, c2], overrides: [ovr("c", ...dueMonthOf(card, at(2026, 11, 1)), 9500)] }),
  "paid current + unpaid upcoming": (card) => {
    const paidAt = afterCutoff(card, at(2026, 10, 2));
    return {
      rows: [
        txn("s3", "c", "payment", 3000, at(2026, 10, 2)),
        txn("s3p", "c", "transfer", -3000, paidAt),
        txn("s15", "c", "payment", 1500, dayjs(paidAt).add(1, "day").toDate()),
      ],
    };
  },
  "TBD current and past-due": () => ({ rows: [txn("t4", "c", "payment", 4000, at(2027, 1, 15))] }),
  "partly paid": (card) => ({
    rows: [txn("h8", "c", "payment", 8000, at(2026, 10, 2)), txn("h3", "c", "transfer", -3000, afterCutoff(card, at(2026, 10, 2)))],
  }),
  "payment tagged to its bill": (card) => {
    const [cycleYear, cycleMonth] = dueMonthOf(card, at(2026, 10, 2));
    return {
      rows: [
        txn("g6", "c", "payment", 6000, at(2026, 10, 2)),
        txn("g6p", "c", "transfer", -6000, at(2026, 10, 3), { cycleYear, cycleMonth }),
        txn("g25", "c", "payment", 2500, at(2026, 11, 10)),
      ],
    };
  },
  "flagged Adjust": (card) => ({
    rows: [
      txn("f7", "c", "adjust", 7000, at(2026, 10, 2), { isStatementAware: true }),
      txn("f2", "c", "transfer", -2000, afterCutoff(card, at(2026, 10, 2))),
    ],
    overrides: [ovr("c", ...dueMonthOf(card, at(2026, 10, 2)), 7000)],
  }),
  "overdue older than the lookback": () => ({
    rows: [
      txn("o5", "c", "payment", 5000, at(2026, 9, 2)),
      ...[[2026, 11], [2027, 1], [2027, 3]].map(([y, m]) => txn(`o${y}-${m}`, "c", "payment", 1000, at(y, m, 1))),
    ],
  }),
  "two cards with one archived": () => ({
    extra: [acct("a", { statementDay: 5, dueDay: 20, archivedAt: at(2027, 0, 15).toISOString() })],
    rows: [txn("a3", "a", "payment", 3000, at(2026, 10, 2)), c8, c2],
  }),
};

const sweepFailures = new Map();
let sweepChecks = 0;
const fail = (invariant, where) => {
  const list = sweepFailures.get(invariant) ?? [];
  list.push(where);
  sweepFailures.set(invariant, list);
};
const sameBill = (x, y) => x != null && y != null && x.year === y.year && x.month === y.month;
const show = (bill) => (bill ? `[${bill.year},${bill.month}] ${bill.remaining}${bill.isPaid ? " paid" : ""}` : "undefined");

const sweepCard = (s, account, now, where) => {
  const due = s.due(account.id);
  const target = s.target(account.id);
  if (account.archivedAt != null) {
    sweepChecks++;
    if (due != null || target != null) {
      fail("archived → undefined", `${where}: due ${show(due)}, target ${show(target)}`);
    }
    return;
  }
  const today = dayjs(now).startOf("day").toDate();
  const home = openCardBills(s.getCardBills, today, OVERDUE_LOOKBACK_MONTHS).filter((b) => b.account.id === account.id);
  const homeOverdue = home.filter((b) => !b.isPaid && b.dueDate < today);
  const ctx = `${where}: due ${show(due)}, target ${show(target)}, Home overdue ${show(homeOverdue[0])}`;
  sweepChecks += 6;
  if (homeOverdue.length > 0 && !(sameBill(due, homeOverdue[0]) && sameBill(target, homeOverdue[0]))) {
    fail("(i) Home's oldest overdue is both helpers' bill", ctx);
  }
  if (due != null && attempt(() => isBillOverdue(due, now)) !== homeOverdue.length > 0) {
    fail("(i) isBillOverdue(due) matches Home's overdue list", ctx);
  }
  if (target != null && !home.some((b) => sameBill(b, target)) && !(isBillTbd(due) && sameBill(target, due))) {
    fail("(ii) target is a bill Home lists or the TBD due bill", ctx);
  }
  if (due != null && due.dueDate < today && due.isPaid) {
    fail("(iii) a due bill due before today is never paid", ctx);
  }
  if (target != null && !isBillTbd(target) && home.find((b) => sameBill(b, target))?.remaining !== target.remaining) {
    fail("(iv) a non-TBD target's remaining equals Home's row", ctx);
  }
  const statement = target && s.getCardBills(target.year, target.month).find((b) => b.account.id === account.id);
  if (target != null && (statement?.remaining !== target.remaining || statement?.paid !== target.paid)) {
    fail("(v) the target is never a derived bill", `${ctx}, statement ${show(statement)}`);
  }
};

for (const [statementDay, dueDay] of cardShapes) {
  const card = acct("c", { statementDay, dueDay });
  for (const [shape, build] of Object.entries(ledgerShapes)) {
    const { rows, overrides = [], extra = [] } = build(card);
    for (let day = dayjs(new Date(2026, 10, 1)); day.isBefore(new Date(2027, 4, 1)); day = day.add(1, "day")) {
      for (const hour of [0, 12]) {
        const now = day.hour(hour).toDate();
        const accounts = [...extra, card];
        const s = scene({ accounts, rows, overrides, now });
        for (const account of accounts) {
          const where = `${statementDay}/${dueDay} ${shape} ${account.id} @ ${day.format("YYYY-MM-DD")} ${hour}:00`;
          const caught = attempt(() => sweepCard(s, account, now, where));
          if (typeof caught === "string") {
            fail("sweep threw", `${where}: ${caught}`);
          }
        }
      }
    }
  }
}
for (const [invariant, list] of sweepFailures) {
  failures.push(invariant);
  console.log(`FAIL sweep ${invariant}: ${list.length} case(s), e.g.\n  ${list.slice(0, 3).join("\n  ")}`);
}
if (sweepFailures.size === 0) {
  passed++;
  console.log(`ok   sweep: ${sweepChecks} invariant checks over ${cardShapes.length} cards × ${Object.keys(ledgerShapes).length} ledgers`);
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length > 0) {
  process.exit(1);
}
