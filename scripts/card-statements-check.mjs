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
const { statementWindow } = await import("@/utils/accounts/statementWindow");
const { groupCardStatements } = await import("@/utils/accounts/groupCardStatements");
const { cardBillsFor } = await import("@/utils/accounts/cardBillsFor");
const { billForPurchase, isBillTbd } = await import("@/utils/cardBills");
const { isBillOverdue } = await import("@/utils/accounts/isBillOverdue");
const { inEffectTransactions } = await import("@/utils/reversals/inEffectTransactions");
const { round } = await import("@/utils/round");
const { at, acct, txn, ovr, world } = await import("./card-world.mjs");

// Statement-cycle grouping (card-installments-p1, A48–A53): the windows tile the calendar, every cycle's bill is the
// app's own cardBillsFor over every `today` window and ledger shape, and the pinned oracles hold. Made-up data only.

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

// ---------- helpers ----------
const ymd = (d) => dayjs(d).format("YYYY-MM-DD");
const monthTag = (year, month) => dayjs(new Date(year, month, 1)).format("YYYY-MM");
const keyOf = (year, month) => `${year}-${month}`;
const dueMonthOf = (statementDay, dueDay, day) => {
  const { dueDate } = billForPurchase(statementDay, dueDay, day);
  return { year: dueDate.getFullYear(), month: dueDate.getMonth() };
};
const inWindow = (day, window) => !day.isBefore(window.startDate, "day") && !day.isAfter(window.cutoff, "day");
const ids = (rows) => rows.map((row) => row.id);
const billFields = (bill) =>
  bill === undefined
    ? undefined
    : { amount: bill.amount, estimate: bill.estimate, paid: bill.paid, remaining: bill.remaining, isPaid: bill.isPaid };
// True when `row` sorts above `prev` (newer, or the same instant with a later id): out of place below it in a newest-first list.
const isAfterInOrder = (row, prev) => row.createdAt > prev.createdAt || (row.createdAt === prev.createdAt && row.id > prev.id);
const isNewestFirst = (cycles) => cycles.every((cycle, i) => i === 0 || cycle.cutoff.getTime() < cycles[i - 1].cutoff.getTime());

// statementDay < dueDay, >, ===, and the short-month clamps.
const CARDS = [
  [5, 25],
  [25, 15],
  [15, 15],
  [31, 15],
  [30, 10],
  [31, 31],
];
const tagOf = (statementDay, dueDay) => `(${statementDay},${dueDay})`;
const BPI = acct("bpi", { type: "debit", statementDay: null, dueDay: null, creditLimit: null });

// ---------- A48 / A49: windows over 24 due months, Nov 2026 → Oct 2028 ----------
const FIRST_DUE = dayjs(new Date(2026, 10, 1));
const windowsOf = (statementDay, dueDay) => {
  const windows = [];
  for (let i = 0; i < 24; i++) {
    const due = FIRST_DUE.add(i, "month");
    windows.push({ year: due.year(), month: due.month(), ...statementWindow(statementDay, dueDay, due.year(), due.month()) });
  }
  return windows;
};

for (const [statementDay, dueDay] of CARDS) {
  const tag = tagOf(statementDay, dueDay);
  const windows = windowsOf(statementDay, dueDay);
  for (let i = 1; i < windows.length; i++) {
    const { year, month, startDate } = windows[i];
    check(`A49-${tag}-${monthTag(year, month)} starts the day after the previous cut-off`, ymd(startDate), ymd(dayjs(windows[i - 1].cutoff).add(1, "day")));
  }
  check(
    `A49-${tag} every startDate is at 00:00`,
    windows.filter(({ startDate }) => !dayjs(startDate).isSame(dayjs(startDate).startOf("day"))).map(({ startDate }) => startDate.toISOString()),
    []
  );

  // Every calendar day from the first start to the last cut-off lies in exactly one window: the one billForPurchase picks.
  const misplaced = [];
  let days = 0;
  const last = windows[windows.length - 1].cutoff;
  for (let day = dayjs(windows[0].startDate); !day.isAfter(last, "day"); day = day.add(1, "day")) {
    days++;
    const holders = windows.filter((window) => inWindow(day, window));
    const lands = dueMonthOf(statementDay, dueDay, day.toDate());
    if (holders.length !== 1 || holders[0].year !== lands.year || holders[0].month !== lands.month) {
      const held = holders.map((window) => monthTag(window.year, window.month)).join("+") || "none";
      misplaced.push(`${day.format("YYYY-MM-DD")}: in ${held}, billForPurchase ${monthTag(lands.year, lands.month)}`);
    }
  }
  check(`A49-${tag} each of ${days} days in exactly one window, its billForPurchase due month`, misplaced, []);

  // One charge per day for the 24 months: each row lands in the cycle whose [startDate, cutoff] holds its day.
  const card = acct(`daily${statementDay}-${dueDay}`, { statementDay, dueDay, createdAt: at(2026, 0, 1, 9).toISOString() });
  const rows = [];
  for (let day = dayjs(windows[0].startDate).hour(12); !day.isAfter(last, "day"); day = day.add(1, "day")) {
    rows.push(txn(`d${day.format("YYYYMMDD")}`, card.id, "payment", 10, day.toDate()));
  }
  const cycles = groupCardStatements({ account: card, ledger: rows, transactions: rows, billOverrides: [], today: at(2027, 5, 15) });
  check(`A48-${tag} daily ledger: cycle keys newest first`, cycles.map((cycle) => cycle.key), [...windows].reverse().map(({ year, month }) => keyOf(year, month)));
  check(`A48-${tag} daily ledger: sorted by cutoff descending`, isNewestFirst(cycles), true);
  check(
    `A48-${tag} daily ledger: cycle dates = statementWindow`,
    cycles.map((cycle) => [cycle.key, ymd(cycle.startDate), ymd(cycle.cutoff), ymd(cycle.dueDate)]),
    [...windows].reverse().map((window) => [keyOf(window.year, window.month), ymd(window.startDate), ymd(window.cutoff), ymd(window.dueDate)])
  );
  const outside = cycles.flatMap((cycle) => cycle.txns.filter((row) => !inWindow(dayjs(row.createdAt), cycle)).map((row) => `${cycle.key}:${row.id}`));
  check(`A48-${tag} daily ledger: every row inside its cycle's window`, outside, []);
  check(`A48-${tag} daily ledger: every row exactly once`, cycles.flatMap((cycle) => ids(cycle.txns)).sort(), ids(rows).sort());
}

// Pinned windows: [startDate, cutoff, dueDate] of the statement due in (year, month).
const pin = (statementDay, dueDay, year, month, expected) => {
  const { startDate, cutoff, dueDate } = statementWindow(statementDay, dueDay, year, month);
  check(`A48-${tagOf(statementDay, dueDay)}-${monthTag(year, month)} pinned window`, [ymd(startDate), ymd(cutoff), ymd(dueDate)], expected);
};
pin(5, 25, 2027, 1, ["2027-01-06", "2027-02-05", "2027-02-25"]);
pin(25, 15, 2027, 0, ["2026-11-26", "2026-12-25", "2027-01-15"]);
pin(15, 15, 2027, 2, ["2027-01-16", "2027-02-15", "2027-03-15"]);
pin(31, 15, 2027, 2, ["2027-02-01", "2027-02-28", "2027-03-15"]);
pin(31, 15, 2028, 2, ["2028-02-01", "2028-02-29", "2028-03-15"]);
pin(30, 10, 2027, 2, ["2027-01-31", "2027-02-28", "2027-03-10"]);
pin(30, 10, 2027, 3, ["2027-03-01", "2027-03-30", "2027-04-10"]);
pin(31, 31, 2027, 1, ["2027-01-01", "2027-01-31", "2027-02-28"]);

// ---------- A51: a reversed pair stays visible in txns without inflating the bill ----------
{
  const S = acct("s", { statementDay: 5, dueDay: 25, createdAt: at(2026, 9, 1, 9).toISOString() });
  const ledger = [
    txn("b1", "bpi", "income", 3000, at(2027, 0, 12)),
    txn("c1", "s", "payment", 1200, at(2027, 0, 10)),
    txn("c2", "s", "payment", 800, at(2027, 0, 20)),
    txn("r2", "s", "reversal", -800, at(2027, 1, 8), { reversesId: "c2" }),
    txn("t1", "s", "transfer", -1200, at(2027, 1, 20)),
  ];
  const cycles = groupCardStatements({ account: S, ledger, transactions: inEffectTransactions(ledger), billOverrides: [], today: at(2027, 1, 22) });
  check("A51 cycles", cycles.map((cycle) => [cycle.year, cycle.month]), [[2027, 2], [2027, 1]]);
  const [mar, feb] = cycles;
  check("A51 Feb 2027 txns", ids(feb.txns), ["c2", "c1"]);
  check("A51 Feb 2027 bill.estimate", feb.bill.estimate, 1200);
  check("A51 Feb 2027 bill.amount", feb.bill.amount, 1200);
  check("A51 Feb 2027 bill.paid", feb.bill.paid, 1200);
  check("A51 Feb 2027 bill.remaining", feb.bill.remaining, 0);
  check("A51 Feb 2027 bill.isPaid", feb.bill.isPaid, true);
  check("A51 Feb 2027 chargesTotal", feb.chargesTotal, 1200);
  check("A51 Feb 2027 paymentsTotal", feb.paymentsTotal, 0);
  check("A51 Feb 2027 isCurrentOpen", feb.isCurrentOpen, false);
  check("A51 Feb 2027 isOverdue", feb.isOverdue, false);
  check("A51 Mar 2027 txns", ids(mar.txns), ["t1", "r2"]);
  check("A51 Mar 2027 bill.estimate", mar.bill.estimate, 0);
  check("A51 Mar 2027 bill.amount", mar.bill.amount, 0);
  check("A51 Mar 2027 isTbd", mar.isTbd, true);
  check("A51 Mar 2027 chargesTotal", mar.chargesTotal, 0);
  check("A51 Mar 2027 paymentsTotal", mar.paymentsTotal, 1200);
  check("A51 Mar 2027 isCurrentOpen", mar.isCurrentOpen, true);
}

// ---------- A52: an override-only cycle (no logged rows) still appears ----------
{
  const O = acct("o", { statementDay: 5, dueDay: 25, createdAt: at(2026, 9, 1, 9).toISOString() });
  const cycles = groupCardStatements({ account: O, ledger: [], transactions: [], billOverrides: [ovr("o", 2026, 11, 2500)], today: at(2027, 1, 22) });
  check("A52 cycles", cycles.map((cycle) => [cycle.year, cycle.month]), [[2027, 2], [2026, 11]]);
  const [mar, dec] = cycles;
  check("A52 Dec 2026 bill.amount", dec.bill.amount, 2500);
  check("A52 Dec 2026 bill.isEstimate", dec.bill.isEstimate, false);
  check("A52 Dec 2026 bill.estimate", dec.bill.estimate, 0);
  check("A52 Dec 2026 bill.paid", dec.bill.paid, 0);
  check("A52 Dec 2026 bill.remaining", dec.bill.remaining, 2500);
  check("A52 Dec 2026 isOverdue", dec.isOverdue, true);
  check("A52 Dec 2026 txns", dec.txns, []);
  check("A52 Mar 2027 isCurrentOpen", mar.isCurrentOpen, true);
  check("A52 Mar 2027 bill.estimate", mar.bill.estimate, 2500);
}

// ---------- A53: a card with no billing cycle has no statements ----------
{
  const charge = (accountId) => [txn("x", accountId, "payment", 500, at(2027, 0, 10))];
  const none = (account) =>
    groupCardStatements({ account, ledger: charge(account.id), transactions: charge(account.id), billOverrides: [ovr(account.id, 2027, 1, 900)], today: at(2027, 1, 22) });
  check("A53 statementDay null", none(acct("nsd", { statementDay: null, dueDay: 25 })), []);
  check("A53 dueDay null", none(acct("ndd", { statementDay: 5, dueDay: null })), []);
  check("A53 debit account", none(acct("deb", { type: "debit", statementDay: 5, dueDay: 25 })), []);
}

// ---------- A48 inactive: cycles the card doesn't bill (before its creation month, due after it's archived) are dropped ----------
// groupCardStatements throwing (e.g. reading a dropped cycle's undefined bill) is a FAIL, not a crash.
const groupedOrFail = (id, args) => {
  try {
    return groupCardStatements(args);
  } catch (error) {
    failures.push(id);
    console.log(`FAIL ${id}: groupCardStatements threw ${error.message}`);
    return null;
  }
};
const parseKey = (key) => {
  const [year, month] = key.split("-").map(Number);
  return { year, month };
};
const checkInactive = (id, { account, ledger, billOverrides, today, keys, dropped, droppedRows }) => {
  const transactions = inEffectTransactions(ledger);
  const billOf = ({ year, month }) => cardBillsFor({ accounts: [account], transactions, billOverrides, year, month, now: today })[0];
  // The premise: the app itself bills none of the dropped months.
  check(`${id}: cardBillsFor bills none of ${dropped.join(", ")}`, dropped.map((key) => [key, billOf(parseKey(key)) === undefined]), dropped.map((key) => [key, true]));
  const cycles = groupedOrFail(id, { account, ledger, transactions, billOverrides, today });
  if (cycles === null) {
    return;
  }
  const cycleKeys = cycles.map((cycle) => cycle.key);
  check(`${id}: cycle keys`, cycleKeys, keys);
  check(`${id}: ${dropped.join(", ")} absent`, dropped.filter((key) => cycleKeys.includes(key)), []);
  check(`${id}: ${droppedRows.join(", ")} in no cycle's txns`, cycles.flatMap((cycle) => ids(cycle.txns)).filter((rowId) => droppedRows.includes(rowId)), []);
  check(
    `${id}: remaining bills = cardBillsFor`,
    cycles.map((cycle) => [cycle.key, billFields(cycle.bill)]),
    cycles.map((cycle) => [cycle.key, billFields(billOf(cycle))])
  );
};

// (a) Created 2027-01-15: the Dec 2026 statement (cut-off Dec 5) predates the creation month — its row and override drop with it.
checkInactive("A48-inactive (a) row before the creation month", {
  account: acct("late", { statementDay: 5, dueDay: 25, createdAt: at(2027, 0, 15, 9).toISOString() }),
  ledger: [
    txn("bpi-in", "bpi", "income", 50000, at(2026, 10, 1)),
    txn("old", "late", "payment", 500, at(2026, 10, 20)),
    txn("new", "late", "payment", 700, at(2027, 0, 20)),
  ],
  billOverrides: [ovr("late", 2026, 11, 900)],
  today: at(2027, 1, 22),
  keys: ["2027-2", "2027-1"],
  dropped: ["2026-11"],
  droppedRows: ["old"],
});

// (b) Archived 2027-01-10: the Feb 2027 (row) and Mar 2027 (override, today) statements fall due after it — dropped.
checkInactive("A48-inactive (b) due after archivedAt", {
  account: acct("arch", {
    statementDay: 5,
    dueDay: 25,
    createdAt: at(2026, 9, 1, 9).toISOString(),
    archivedAt: at(2027, 0, 10, 9).toISOString(),
  }),
  ledger: [
    txn("bpi-in", "bpi", "income", 50000, at(2026, 9, 2)),
    txn("a", "arch", "payment", 400, at(2026, 9, 20)),
    txn("b", "arch", "payment", 300, at(2027, 0, 8)),
  ],
  billOverrides: [ovr("arch", 2027, 2, 800)],
  today: at(2027, 1, 22),
  keys: ["2026-10"],
  dropped: ["2027-1", "2027-2"],
  droppedRows: ["b"],
});

// ---------- A50: parity with cardBillsFor over every `today` window × ledger shape ----------
const sumPositive = (rows) => round(rows.reduce((sum, { amount }) => (amount > 0 ? sum + amount : sum), 0), 2);
const sumCredits = (rows) => round(rows.reduce((sum, { amount }) => (amount < 0 ? sum - amount : sum), 0), 2);

// The card's charges on the Jan/Feb/Mar 2027 windows' boundaries: startDate 00:00, mid-cycle, cutoff 23:59:59, cutoff + 1 day 00:00.
const boundaryCharges = (windows) =>
  windows.flatMap((window, i) => {
    const start = dayjs(window.startDate);
    const cutoff = dayjs(window.cutoff);
    const mid = start.add(Math.floor(cutoff.diff(start, "day") / 2), "day").hour(10);
    return [
      txn(`s${i}`, "card", "payment", 100 + i, start.startOf("day").toDate()),
      txn(`m${i}`, "card", "payment", 250.5, mid.toDate()),
      txn(`c${i}`, "card", "payment", 75.25, cutoff.hour(23).minute(59).second(59).toDate()),
      txn(`n${i}`, "card", "payment", 40, cutoff.add(1, "day").startOf("day").toDate()),
    ];
  });

// Each shape: the card's rows plus any extra bpi rows and overrides. `feb` is the Feb 2027 bill's window.
const SHAPES = {
  "logged charges": () => ({ card: [], bpi: [], overrides: [] }),
  "typed override": () => ({ card: [], bpi: [], overrides: [ovr("card", 2027, 1, 300)] }),
  "unlogged shortfall": () => ({ card: [], bpi: [], overrides: [ovr("card", 2027, 1, 5000)] }),
  paysBillEarly: (feb) => {
    const when = dayjs(feb.startDate).add(1, "day").hour(10).toDate();
    return {
      card: [txn("early", "card", "transfer", -200, when, { cycleYear: 2027, cycleMonth: 1, transferId: "x1" })],
      bpi: [txn("early-from", "bpi", "transfer", -200, when, { transferId: "x1" })],
      overrides: [],
    };
  },
  adjustsOwnCycle: (feb) => ({
    card: [txn("adj", "card", "adjust", -150, dayjs(feb.startDate).add(2, "day").hour(10).toDate(), { isStatementAware: true })],
    bpi: [],
    overrides: [ovr("card", 2027, 1, 600)],
  }),
  reversals: (feb) => ({
    card: [
      txn("rv-c", "card", "payment", 500, dayjs(feb.startDate).add(3, "day").hour(10).toDate()),
      txn("rv-r", "card", "reversal", -500, dayjs(feb.cutoff).add(3, "day").hour(10).toDate(), { reversesId: "rv-c" }),
    ],
    bpi: [],
    overrides: [],
  }),
  "third account": (feb) => {
    const when = dayjs(feb.cutoff).add(4, "day").hour(10).toDate();
    return {
      card: [txn("pay", "card", "transfer", -1000, when, { transferId: "x2" })],
      bpi: [txn("pay-from", "bpi", "transfer", -1000, when, { transferId: "x2" }), txn("salary", "bpi", "income", 20000, at(2027, 1, 1))],
      overrides: [],
    };
  },
};

const TODAYS = {
  "before due day": (feb) => dayjs(feb.dueDate).subtract(2, "day"),
  "between due day and next cut-off": (feb) => dayjs(feb.dueDate).add(2, "day").hour(10),
  "on cut-off": (feb) => dayjs(feb.cutoff).hour(10),
  "after cut-off": (feb) => dayjs(feb.cutoff).add(2, "day").hour(10),
};

let combinations = 0;
for (const [statementDay, dueDay] of CARDS) {
  const tag = tagOf(statementDay, dueDay);
  const card = acct("card", { statementDay, dueDay, createdAt: at(2026, 9, 1, 9).toISOString() });
  const feb = statementWindow(statementDay, dueDay, 2027, 1);
  const windows = [0, 1, 2].map((month) => statementWindow(statementDay, dueDay, 2027, month));
  for (const [todayName, todayOf] of Object.entries(TODAYS)) {
    const today = todayOf(feb).toDate();
    for (const [shapeName, shapeOf] of Object.entries(SHAPES)) {
      combinations++;
      const id = `A50-${tag} ${todayName} × ${shapeName}`;
      const shape = shapeOf(feb);
      // A third account's rows come first in the ledger, in every shape.
      const ledger = [txn("bpi-in", "bpi", "income", 50000, at(2027, 0, 3)), ...shape.bpi, ...boundaryCharges(windows), ...shape.card];
      const transactions = inEffectTransactions(ledger);
      const billOverrides = shape.overrides;
      const cycles = groupCardStatements({ account: card, ledger, transactions, billOverrides, today });
      const app = world({ accounts: [BPI, card], rows: transactions, overrides: billOverrides, now: today });
      const billOf = ({ year, month }) => cardBillsFor({ accounts: [card], transactions, billOverrides, year, month, now: today })[0];

      // The cycles: the due months of the card's rows, its overrides and today, kept only while the card bills them.
      const months = new Map();
      const addMonth = (due) => {
        months.set(keyOf(due.year, due.month), due);
      };
      for (const row of ledger) {
        if (row.accountId === "card") {
          addMonth(dueMonthOf(statementDay, dueDay, new Date(row.createdAt)));
        }
      }
      for (const { year, month } of billOverrides) {
        addMonth({ year, month });
      }
      addMonth(dueMonthOf(statementDay, dueDay, today));
      const active = [...months.values()].filter((due) => billOf(due) !== undefined);
      const expectedKeys = active
        .map((due) => ({ key: keyOf(due.year, due.month), cutoff: statementWindow(statementDay, dueDay, due.year, due.month).cutoff }))
        .sort((x, y) => y.cutoff.getTime() - x.cutoff.getTime())
        .map(({ key }) => key);
      check(`${id}: cycle keys`, cycles.map((cycle) => cycle.key), expectedKeys);
      check(`${id}: sorted by cutoff descending, unique keys`, [isNewestFirst(cycles), new Set(cycles.map((cycle) => cycle.key)).size], [true, cycles.length]);

      check(
        `${id}: bill = cardBillsFor`,
        cycles.map((cycle) => [cycle.key, billFields(cycle.bill)]),
        cycles.map((cycle) => [cycle.key, billFields(billOf(cycle))])
      );
      check(
        `${id}: bill = world().bill`,
        cycles.map((cycle) => [cycle.key, billFields(cycle.bill)]),
        cycles.map((cycle) => [cycle.key, billFields(app.bill("card", cycle.year, cycle.month))])
      );
      check(
        `${id}: dates = statementWindow`,
        cycles.map((cycle) => [cycle.key, ymd(cycle.startDate), ymd(cycle.cutoff), ymd(cycle.dueDate)]),
        cycles.map((cycle) => {
          const window = statementWindow(statementDay, dueDay, cycle.year, cycle.month);
          return [cycle.key, ymd(window.startDate), ymd(window.cutoff), ymd(window.dueDate)];
        })
      );
      check(
        `${id}: isOverdue / isTbd / isCurrentOpen`,
        cycles.map((cycle) => [cycle.key, cycle.isOverdue, cycle.isTbd, cycle.isCurrentOpen]),
        cycles.map((cycle) => {
          const bill = billOf(cycle);
          return [cycle.key, isBillOverdue(bill, today), isBillTbd(bill), !dayjs(cycle.cutoff).isBefore(today, "day")];
        })
      );

      // Every raw row of the card in a billed cycle appears exactly once, in its own cycle; no other account's row does.
      const activeKeys = new Set(expectedKeys);
      const expectedRows = ledger
        .filter((row) => row.accountId === "card")
        .map((row) => {
          const due = dueMonthOf(statementDay, dueDay, new Date(row.createdAt));
          return `${keyOf(due.year, due.month)}:${row.id}`;
        })
        .filter((entry) => activeKeys.has(entry.split(":")[0]))
        .sort();
      check(`${id}: raw rows by cycle`, cycles.flatMap((cycle) => cycle.txns.map((row) => `${cycle.key}:${row.id}`)).sort(), expectedRows);
      // createdAt desc, then id desc: n{i} (cutoff + 1 day 00:00) and s{i+1} (next startDate 00:00) share an instant.
      check(
        `${id}: txns newest first, id desc on a tie`,
        cycles.filter((cycle) => cycle.txns.some((row, i) => i > 0 && isAfterInOrder(row, cycle.txns[i - 1]))).map((cycle) => cycle.key),
        []
      );

      check(
        `${id}: chargesTotal / paymentsTotal`,
        cycles.map((cycle) => [cycle.key, cycle.chargesTotal, cycle.paymentsTotal]),
        cycles.map((cycle) => {
          const rows = transactions.filter((row) => {
            if (row.accountId !== "card") {
              return false;
            }
            const due = dueMonthOf(statementDay, dueDay, new Date(row.createdAt));
            return due.year === cycle.year && due.month === cycle.month;
          });
          return [cycle.key, sumPositive(rows), sumCredits(rows)];
        })
      );
    }
  }
}
check(`A50 sweep covers 6 cards × 4 todays × 7 shapes (${combinations} combinations)`, combinations, CARDS.length * Object.keys(TODAYS).length * Object.keys(SHAPES).length);
console.log(`A50 combinations: ${combinations}`);

console.log(`card-statements-check: ${passed} passed, ${failures.length} failed`);
if (failures.length > 0) {
  console.log(`failed: ${failures.join(", ")}`);
  process.exit(1);
}
