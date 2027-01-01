import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { isDeepStrictEqual } from "node:util";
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
const { cardLedger } = await import("../utils/accounts/cardLedger.ts");
const { historyStart } = await import("../utils/netWorth/historyStart.ts");
const { netWorthHistory } = await import("../utils/netWorth/netWorthHistory.ts");
const { windowPoints } = await import("../utils/netWorth/windowPoints.ts");
const { inEffectTransactions } = await import("../utils/reversals/inEffectTransactions.ts");
const { formatSavingsRate, savingsRate } = await import("../utils/stats/savingsRate.ts");
const { at, heroNetWorth, makeAccount, makeBenchWorld, makeCard, makeLoan, makeReversal, makeStressWorld, makeTxn, makeWorld, replayPoint } =
  await import("./net-worth-history-worlds.mjs");

// A7: pins the net-worth history helpers (docs/research/design/net-worth-history-calc.md § Worked oracle and
// § Check script spec). Made-up data only; every random choice comes from the seeded worlds module.

let passed = 0;
const failures = [];
const show = (value) => JSON.stringify(value) ?? "undefined";
const check = (id, actual, expected) => {
  try {
    assert.deepEqual(actual, expected);
    passed++;
    console.log(`ok   ${id}`);
  } catch {
    failures.push(id);
    console.log(`FAIL ${id}: expected ${show(expected)}, got ${show(actual)}`);
  }
};

const TODAY = "2026-05-15";
const history = ({ accounts, ledger = [], loans = [], billOverrides = [], today = TODAY }) =>
  netWorthHistory({ accounts, ledger, billOverrides, loans, today });
const field = (points, name) => points.map((point) => point[name]);
const keys = (points) => field(points, "key");
const opening = (id, accountId, amount, when) => makeTxn(id, accountId, "adjust", amount, when);
const pick = ({ assets, lent, owed, net }) => ({ assets, lent, owed, net });

// ---------- W1: a payment reverted a month later ----------
{
  const created = at(2026, 0, 10);
  const payment = makeTxn("pay", "d1", "payment", -2000, at(2026, 0, 20));
  const points = history({
    accounts: [makeAccount("d1", { createdAt: created.toISOString() })],
    ledger: [opening("open", "d1", 10000, created), payment, makeReversal(payment, at(2026, 1, 3), "rev")],
  });
  check("W1 keys", keys(points), ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05"]);
  check("W1 net", field(points, "net"), [8000, 10000, 10000, 10000, 10000]);
  check("W1 only the last point is today", field(points, "isToday"), [false, false, false, false, true]);
}

// ---------- W2: a card's typed statement and a reversed charge ----------
{
  const card = makeCard("card");
  const small = makeTxn("c1", "card", "payment", 500, at(2026, 0, 20));
  const large = makeTxn("c2", "card", "payment", 300, at(2026, 0, 25));
  const ledger = [small, large, makeReversal(large, at(2026, 2, 10), "rev")];
  const billOverrides = [{ accountId: "card", year: 2026, month: 1, amount: 1000 }];
  const points = history({ accounts: [card], ledger, billOverrides });
  check("W2 owed", field(points, "owed"), [800, 1000, 1000, 1000, 1000]);
  check("W2 raw-ledger trap is real", accountBalances({ accounts: [card], transactions: ledger, billOverrides }).card, 700);
}

// ---------- W3 / W3b: a loan lent and then reverted ----------
{
  const lentAt = at(2026, 0, 15);
  const revertedAt = at(2026, 2, 5);
  const loan = makeLoan("loan", { accountId: "d1", lentAt: lentAt.toISOString(), revertedAt: revertedAt.toISOString() });
  const loanOut = makeTxn("out", "d1", "loan_out", -1000, lentAt, { loanId: "loan" });
  const accounts = [makeAccount("d1")];
  const funded = history({
    accounts,
    ledger: [opening("open", "d1", 5000, at(2026, 0, 1)), loanOut, makeReversal(loanOut, revertedAt, "rev")],
    loans: [loan],
  });
  check("W3 net", field(funded, "net"), [5000, 5000, 5000, 5000, 5000]);
  check("W3 lent", field(funded, "lent"), [1000, 1000, 0, 0, 0]);
  check("W3 assets", field(funded, "assets"), [4000, 4000, 5000, 5000, 5000]);

  const preRecur = history({
    accounts,
    ledger: [opening("open", "d1", 5000, at(2026, 0, 1))],
    loans: [{ ...loan, accountId: null }],
  });
  check("W3b net", field(preRecur, "net"), [6000, 6000, 5000, 5000, 5000]);
}

// ---------- W4: a monthly-balance loan with a repayment reverted in April ----------
{
  const lentAt = at(2026, 0, 10);
  const repayment = makeTxn("pay", "cash", "loan_in", 5000, at(2026, 1, 20), { loanId: "loan" });
  const points = history({
    accounts: [makeAccount("cash", { type: "cash" })],
    ledger: [
      opening("open", "cash", 20000, at(2026, 0, 1)),
      makeTxn("out", "cash", "loan_out", -10000, lentAt, { loanId: "loan" }),
      repayment,
      makeReversal(repayment, at(2026, 3, 2), "rev"),
    ],
    loans: [makeLoan("loan", { principal: 10000, accountId: "cash", lentAt: lentAt.toISOString(), interest: { type: "monthly_balance", rate: 2 } })],
  });
  check("W4 lent", field(points, "lent"), [10000, 5200, 5304, 10612.08, 10824.32]);
  check("W4 net", field(points, "net"), [20000, 20200, 20304, 20612.08, 20824.32]);
}

// ---------- W5: the chart starts at the first account, not at an older pre-Recur loan ----------
{
  const created = at(2026, 0, 5);
  const accounts = [makeAccount("cash", { type: "cash", createdAt: created.toISOString() })];
  const ledger = [opening("open", "cash", 2000, created)];
  const loans = [makeLoan("old", { accountId: null, lentAt: at(2024, 2, 1).toISOString() })];
  const points = history({ accounts, ledger, loans, today: "2026-03-15" });
  check("W5 net", field(points, "net"), [3000, 3000, 3000]);
  check("W5 keys", keys(points), ["2026-01", "2026-02", "2026-03"]);
  check("W5 historyStart", historyStart(accounts, ledger)?.getTime(), new Date(2026, 0, 1).getTime());
}

// ---------- W6: a statement whose cut-off is still ahead counts only today ----------
{
  const points = history({
    accounts: [makeCard("card")],
    ledger: [makeTxn("c1", "card", "payment", 400, at(2026, 1, 10))],
    billOverrides: [{ accountId: "card", year: 2026, month: 2, amount: 900 }],
    today: "2026-03-03",
  });
  check("W6 keys", keys(points), ["2026-01", "2026-02", "2026-03"]);
  check("W6 owed", field(points, "owed"), [0, 400, 900]);
}

// ---------- W7: a reversal stamped at its original's own time ----------
{
  const monthEnd = new Date(dayjs(at(2026, 0, 15)).endOf("month").valueOf());
  const atEdge = makeTxn("edge", "d1", "payment", -700, monthEnd);
  const midMonth = makeTxn("mid", "d1", "payment", -100, at(2026, 1, 10));
  const points = history({
    accounts: [makeAccount("d1")],
    ledger: [
      opening("open", "d1", 5000, at(2026, 0, 1)),
      atEdge,
      makeReversal(atEdge, at(2026, 0, 5), "rev-edge"),
      midMonth,
      makeReversal(midMonth, at(2026, 1, 5), "rev-mid"),
    ],
  });
  check("W7 reversed pairs never count", field(points, "net"), [5000, 5000, 5000, 5000, 5000]);
}

// ---------- W8: a brand-new account has only today's point ----------
{
  const created = at(2026, 4, 2);
  const accounts = [makeAccount("cash", { type: "cash", createdAt: created.toISOString() })];
  const points = history({ accounts });
  check("W8 one point", points.length, 1);
  check("W8 is today", points[0].isToday, true);
  check("W8 key", points[0].key, "2026-05");
  check("W8 historyStart", historyStart(accounts, [])?.getTime(), new Date(2026, 4, 1).getTime());
}

// ---------- W9: a loan paid out of a billable card ----------
{
  const lentAt = at(2026, 0, 15);
  const points = history({
    accounts: [makeAccount("cash", { type: "cash", createdAt: at(2025, 11, 1).toISOString() }), makeCard("card", { createdAt: at(2025, 11, 1).toISOString() })],
    ledger: [
      opening("open", "cash", 3000, at(2025, 11, 1)),
      makeTxn("out", "card", "loan_out", 1000, lentAt, { loanId: "loan" }),
    ],
    loans: [makeLoan("loan", { accountId: "card", lentAt: lentAt.toISOString() })],
  });
  check("W9 keys start in December", keys(points).slice(0, 2), ["2025-12", "2026-01"]);
  check("W9 December", pick(points[0]), { assets: 3000, lent: 0, owed: 0, net: 3000 });
  check("W9 January", pick(points[1]), { assets: 3000, lent: 1000, owed: 1000, net: 3000 });
}

// ---------- W10: the other interest modes, one loan per world ----------
{
  const lentAt = at(2026, 0, 10);
  const lentByMonth = (interest) =>
    field(
      history({
        accounts: [makeAccount("cash", { type: "cash" })],
        ledger: [
          opening("open", "cash", 10000, at(2026, 0, 1)),
          makeTxn("out", "cash", "loan_out", -1000, lentAt, { loanId: "loan" }),
        ],
        loans: [makeLoan("loan", { accountId: "cash", lentAt: lentAt.toISOString(), interest })],
      }),
      "lent"
    ).slice(0, 3);
  check("W10 fixed 100", lentByMonth({ type: "fixed", amount: 100 }), [1100, 1100, 1100]);
  check("W10 percent_once 5%", lentByMonth({ type: "percent_once", rate: 5 }), [1050, 1050, 1050]);
  check("W10 monthly_principal 2%", lentByMonth({ type: "monthly_principal", rate: 2 }), [1000, 1020, 1040]);
  check("W10 none", lentByMonth({ type: "none" }), [1000, 1000, 1000]);
}

// ---------- historyStart ----------
{
  const account = makeAccount("late", { createdAt: at(2026, 2, 10).toISOString() });
  check("historyStart no accounts", historyStart([], [makeTxn("t", "x", "income", 1, at(2026, 0, 1))]), null);
  check("historyStart row before its account moves the start back", historyStart([account], [makeTxn("t", "late", "income", 1, at(2026, 0, 20))])?.getTime(), new Date(2026, 0, 1).getTime());
  check("historyStart row on a missing account is ignored", historyStart([account], [makeTxn("t", "gone", "income", 1, at(2026, 0, 20))])?.getTime(), new Date(2026, 2, 1).getTime());
  const preRecur = history({ accounts: [account], loans: [makeLoan("old", { accountId: null, lentAt: at(2024, 0, 1).toISOString() })] });
  check("historyStart pre-Recur loan never moves the start", keys(preRecur)[0], "2026-03");
  check("no accounts: only today's point", history({ accounts: [] }).map(pick), [{ assets: 0, lent: 0, owed: 0, net: 0 }]);
}

// ---------- edge cases ----------
{
  const created = at(2026, 0, 1);
  const future = history({
    accounts: [makeAccount("d1")],
    ledger: [opening("open", "d1", 1000, created), makeTxn("later", "d1", "income", 500, at(2026, 5, 1))],
  });
  check("future-dated row counts only in today's point", field(future, "net"), [1000, 1000, 1000, 1000, 1500]);

  const backdated = history({
    accounts: [makeAccount("d1", { createdAt: at(2026, 2, 10).toISOString() })],
    ledger: [opening("open", "d1", 1000, at(2026, 2, 10)), makeTxn("adj", "d1", "adjust", -300, at(2026, 0, 20))],
  });
  check("backdated adjustment counts on its own date", field(backdated, "net"), [-300, -300, 700, 700, 700]);

  const archived = history({
    accounts: [makeAccount("old", { archivedAt: at(2026, 2, 1).toISOString() }), makeAccount("d1")],
    ledger: [opening("o1", "old", 400, at(2026, 0, 1)), opening("o2", "d1", 600, at(2026, 0, 1))],
  });
  check("archived account stays in every point", field(archived, "net"), [1000, 1000, 1000, 1000, 1000]);

  const dangling = history({
    accounts: [makeAccount("d1")],
    ledger: [opening("open", "d1", 100, created)],
    loans: [makeLoan("orphan", { accountId: "gone", lentAt: at(2026, 1, 10).toISOString() })],
  });
  check("loan on a deleted account counts like a pre-Recur loan", field(dangling, "lent"), [0, 1000, 1000, 1000, 1000]);

  const lastDay = history({ accounts: [makeAccount("d1")], ledger: [opening("open", "d1", 100, created)], today: "2026-03-31" });
  check("today on a month's last day: that month has only today's point", keys(lastDay), ["2026-01", "2026-02", "2026-03"]);
}

// ---------- windowPoints ----------
{
  const series = (count) =>
    Array.from({ length: count }, (_, i) => ({
      key: `p${i + 1}`,
      date: new Date(2026, i, 28),
      isToday: i === count - 1,
      assets: i,
      lent: 0,
      owed: 0,
      net: i,
    }));
  const three = series(3);
  const twenty = series(20);
  const snapshot = [...twenty];
  check("windowPoints 6m on 3 points", windowPoints(three, "6m").length, 3);
  check("windowPoints 6m on 20 points", windowPoints(twenty, "6m").length, 6);
  check("windowPoints 6m ends on the 20th", windowPoints(twenty, "6m").at(-1)?.key, "p20");
  check("windowPoints 12m on 20 points", windowPoints(twenty, "12m").length, 12);
  check("windowPoints all on 20 points", windowPoints(twenty, "all"), twenty);
  check("windowPoints leaves its input alone", twenty, snapshot);
}

// ---------- savingsRate / formatSavingsRate ----------
{
  check("savingsRate 1000/750", savingsRate({ income: 1000, spending: 750 }), 25);
  check("savingsRate 200/143", savingsRate({ income: 200, spending: 143 }), 29);
  check("savingsRate 1000/1285", savingsRate({ income: 1000, spending: 1285 }), -28);
  check("savingsRate zero income", savingsRate({ income: 0, spending: 50 }), null);
  check("savingsRate negative income", savingsRate({ income: -5, spending: 10 }), null);
  check("savingsRate 1000/1000 is +0", Object.is(savingsRate({ income: 1000, spending: 1000 }), 0), true);
  check("formatSavingsRate 0", formatSavingsRate(0), "0%");
  check("formatSavingsRate -8", formatSavingsRate(-8), "\u22128%");
  check("formatSavingsRate 23", formatSavingsRate(23), "23%");
}

// ---------- S1 replay sweep and S2 today parity ----------
{
  const WORLDS = 300;
  const mismatches = [];
  const parityMismatches = [];
  let compared = 0;
  let billableReversalWorlds = 0;

  for (let seed = 1; seed <= WORLDS; seed++) {
    const world = makeWorld(seed);
    const points = netWorthHistory(world);
    const billable = new Set(world.accounts.filter((a) => a.type === "credit" && a.statementDay != null && a.dueDay != null).map((a) => a.id));
    if (world.ledger.some((row) => row.kind === "reversal" && billable.has(row.accountId))) {
      billableReversalWorlds++;
    }

    for (const point of points) {
      if (point.isToday) {
        continue;
      }
      compared++;
      const replayed = replayPoint(world, dayjs(point.date).valueOf(), dayjs(point.date).format("YYYY-MM-DD"));
      if (!isDeepStrictEqual(pick(point), replayed)) {
        mismatches.push(`${seed}:${point.key}`);
      }
    }

    const live = heroNetWorth(world);
    const last = points.at(-1);
    if (last?.isToday !== true || !isDeepStrictEqual(pick(last), live) || points.slice(0, -1).some((p) => p.isToday)) {
      parityMismatches.push(`${seed}:${last?.key}`);
    }
  }

  check(`S1 replay sweep: ${WORLDS} worlds, ${compared} points`, mismatches, []);
  check("S1 sweep is not vacuous: over 2,000 points", compared > 2000, true);
  check("S1 sweep is not vacuous: a reversal on a billable card", billableReversalWorlds > 0, true);
  check(`S2 today parity: ${WORLDS} worlds`, parityMismatches, []);
}

// ---------- P1-P11: the last point is the Accounts net worth card, for a typed statement above its logged charges ----------
{
  const d1 = makeAccount("d1");
  const card = makeCard("card");
  const funded = opening("o1", "d1", 10000, at(2026, 0, 1));
  const c1 = makeTxn("c1", "card", "payment", 300, at(2026, 2, 10));
  const c2 = makeTxn("c2", "card", "payment", 200, at(2026, 2, 20));
  // The April statement (due month index 3, cut-off Apr 5) typed above the 500 logged by then.
  const april = { accountId: "card", year: 2026, month: 3, amount: 1200 };
  const base = { accounts: [d1, card], ledger: [funded, c1, c2], billOverrides: [april], loans: [], today: TODAY };
  const withLedger = (...rows) => ({ ...base, ledger: [...base.ledger, ...rows] });
  const loanOut = makeTxn("out", "d1", "loan_out", -1000, at(2026, 1, 10), { loanId: "L" });
  const loan = makeLoan("L", { accountId: "d1", lentAt: at(2026, 1, 10).toISOString(), interest: { type: "none" } });

  // `before` is the previous month-end's owed for a world whose month-end path is meant to differ from today.
  const prove = (id, world, { owed, today, before }) => {
    const points = history(world);
    const last = points.at(-1);
    check(`${id} today = Accounts hero`, pick(last), heroNetWorth(world));
    check(`${id} last point is today`, last.isToday, true);
    check(`${id} today`, pick(last), today);
    check(`${id} owed`, field(points, "owed"), owed);
    if (before == null) {
      check(`${id} month-end path = today`, pick(points.at(-2)), pick(last));
    } else {
      check(`${id} month-end owed differs from today`, [points.at(-2).owed, last.owed], [before, today.owed]);
    }
    const walked = world.accounts.find((account) => account.id === "card");
    const rows = inEffectTransactions(world.ledger).filter((row) => row.accountId === "card");
    const unlogged = cardLedger({ account: walked, txns: rows, billOverrides: world.billOverrides }).some((row) => row.kind === "unlogged");
    check(`${id} statement is unlogged-heavy`, unlogged, true);
    return points;
  };

  const p1 = prove("P1 closed cut-off", base, {
    owed: [0, 0, 500, 1200, 1200],
    today: { assets: 10000, lent: 0, owed: 1200, net: 8800 },
  });
  // The guard: the typed statement is above the logged charges, and April carries the typed amount, not the logged one.
  check("P1 typed statement exceeds the logged charges", [april.amount > c1.amount + c2.amount, p1[3].owed], [true, april.amount]);

  // `todayNetWorth` (the Accounts hero) is carried verbatim by today's point; the month-end points don't move.
  const sentinel = { assets: 111, lent: 22, owed: 33, net: 100 };
  const overridden = netWorthHistory({ ...base, todayNetWorth: sentinel });
  check("P1 todayNetWorth override: today's point carries it verbatim", pick(overridden.at(-1)), sentinel);
  check("P1 todayNetWorth override: today's point keeps its key and flag", [overridden.at(-1).key, overridden.at(-1).isToday], [p1.at(-1).key, true]);
  check("P1 todayNetWorth override: month-end points unchanged", overridden.slice(0, -1), p1.slice(0, -1));

  prove(
    "P2 future cut-off",
    {
      ...base,
      ledger: [funded, makeTxn("c3", "card", "payment", 400, at(2026, 4, 10))],
      billOverrides: [{ accountId: "card", year: 2026, month: 5, amount: 900 }],
    },
    { owed: [0, 0, 0, 0, 900], today: { assets: 10000, lent: 0, owed: 900, net: 9100 }, before: 0 }
  );

  // March's -700 is #197's replay-pinned reading: a bill paid before its statement closed is a card credit at that
  // month-end. Recorded, not to be "fixed".
  prove(
    "P3 early payment",
    withLedger(
      makeTxn("e1", "d1", "transfer", -1200, at(2026, 2, 30), { transferId: "x1" }),
      makeTxn("e2", "card", "transfer", -1200, at(2026, 2, 30), { transferId: "x1", cycleYear: 2026, cycleMonth: 3 })
    ),
    { owed: [0, 0, -700, 0, 0], today: { assets: 8800, lent: 0, owed: 0, net: 8800 } }
  );

  prove("P4 flagged adjust", withLedger(makeTxn("a1", "card", "adjust", 300, at(2026, 2, 25), { isStatementAware: true })), {
    owed: [0, 0, 800, 1500, 1500],
    today: { assets: 10000, lent: 0, owed: 1500, net: 8500 },
  });

  prove("P5 legacy adjust", withLedger(makeTxn("a2", "card", "adjust", 700, at(2026, 3, 10))), {
    owed: [0, 0, 500, 1200, 1200],
    today: { assets: 10000, lent: 0, owed: 1200, net: 8800 },
  });

  const reversed = withLedger(makeReversal(c1, at(2026, 3, 20), "r1"));
  prove("P6 reversed charge", reversed, {
    owed: [0, 0, 500, 1200, 1200],
    today: { assets: 10000, lent: 0, owed: 1200, net: 8800 },
  });
  check(
    "P6 raw-ledger trap is real",
    accountBalances({ accounts: reversed.accounts, transactions: reversed.ledger, billOverrides: reversed.billOverrides }).card,
    900
  );

  prove(
    "P7 archived card",
    {
      ...base,
      accounts: [d1, makeCard("card", { archivedAt: at(2026, 4, 1).toISOString() })],
      billOverrides: [april, { accountId: "card", year: 2026, month: 4, amount: 2000 }],
    },
    { owed: [0, 0, 500, 1200, 1200], today: { assets: 10000, lent: 0, owed: 1200, net: 8800 } }
  );

  prove(
    "P8 rounding",
    {
      ...base,
      ledger: [
        opening("o1", "d1", 0.1, at(2026, 0, 1)),
        makeTxn("i1", "d1", "income", 0.2, at(2026, 0, 1, 11)),
        makeTxn("r1", "card", "payment", 333.33, at(2026, 2, 11)),
        makeTxn("r2", "card", "payment", 333.33, at(2026, 2, 12)),
        makeTxn("r3", "card", "payment", 333.33, at(2026, 2, 13)),
      ],
      billOverrides: [{ ...april, amount: 1000.1 }],
    },
    { owed: [0, 0, 999.99, 1000.1, 1000.1], today: { assets: 0.3, lent: 0, owed: 1000.1, net: -999.8 } }
  );

  // Four points: the statement closes today, so today already owes 1200 while March's month-end still owes 500.
  prove(
    "P9 today = cut-off day",
    { ...base, today: "2026-04-05" },
    { owed: [0, 0, 500, 1200], today: { assets: 10000, lent: 0, owed: 1200, net: 8800 }, before: 500 }
  );

  const lent = { ...withLedger(loanOut), loans: [loan] };
  prove("P10 with a loan", lent, {
    owed: [0, 0, 500, 1200, 1200],
    today: { assets: 9000, lent: 1000, owed: 1200, net: 8800 },
  });

  prove("P11 combined", { ...lent, ledger: [...lent.ledger, makeReversal(c1, at(2026, 3, 20), "r1")] }, {
    owed: [0, 0, 500, 1200, 1200],
    today: { assets: 9000, lent: 1000, owed: 1200, net: 8800 },
  });
}

// ---------- benchmark ----------
{
  // Measured history/replay ratio: 0.14-0.28 idle, 0.14-0.26 under 6-worker CPU load (noise moves both sides together).
  // 0.5 sits ~1.8× above the worst of those and still below 1, so a ~3× slowdown of the incremental path fails it.
  const MAX_REPLAY_RATIO = 0.5;
  const MAX_STRESS_MEDIAN_MS = 10_000;
  const RUNS = 5;
  const median = (values) => [...values].sort((x, y) => x - y)[Math.floor(values.length / 2)];
  const time = (fn) => {
    const started = performance.now();
    const result = fn();
    return { ms: performance.now() - started, result };
  };
  const measure = (world, { shouldReplay }) => {
    const historyRuns = [];
    const replayRuns = [];
    let points = [];
    for (let i = 0; i < RUNS; i++) {
      const runHistory = () => {
        const { ms, result } = time(() => netWorthHistory(world));
        historyRuns.push(ms);
        if (i === 0) {
          points = result.filter((point) => !point.isToday);
        }
      };
      const runReplay = () => {
        replayRuns.push(
          time(() => {
            for (const point of points) {
              replayPoint(world, dayjs(point.date).valueOf(), dayjs(point.date).format("YYYY-MM-DD"));
            }
          }).ms
        );
      };
      if (!shouldReplay) {
        runHistory();
      } else if (i % 2 === 0) {
        runHistory();
        runReplay();
      } else {
        runReplay();
        runHistory();
      }
    }
    return {
      median: median(historyRuns),
      replay: shouldReplay ? median(replayRuns) : null,
      points: points.length,
      rows: world.ledger.length,
    };
  };

  const bench = measure(makeBenchWorld(1), { shouldReplay: true });
  console.log(
    `bench netWorthHistory median ${bench.median.toFixed(1)} ms; per-month-end replay median ${bench.replay.toFixed(1)} ms; ratio ${(bench.median / bench.replay).toFixed(2)} (${bench.rows} rows, ${bench.points} month-ends + today)`
  );
  check(`B1 5-year, ${bench.rows}-row median under ${MAX_REPLAY_RATIO}× the per-month-end replay median`, bench.median < bench.replay * MAX_REPLAY_RATIO, true);
  check("B1 benchmark world has 60 month-ends", bench.points >= 59, true);

  const stress = measure(makeStressWorld(1), { shouldReplay: false });
  console.log(`stress netWorthHistory median ${stress.median.toFixed(1)} ms (${stress.rows} rows, ${stress.points} month-ends + today)`);
  // Loose ceiling: catches a genuine O(N²) regression, tolerates slow or loaded CI machines.
  check(`B2 10-year, ${stress.rows}-row stress median under ${MAX_STRESS_MEDIAN_MS} ms`, stress.median < MAX_STRESS_MEDIAN_MS, true);
}

console.log(`\nnet-worth-history-check: ${passed} passed, ${failures.length} failed`);
if (failures.length > 0) {
  process.exit(1);
}
