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
const { billForPurchase, compareCardTxns, isBillTbd, paysBillEarly } = await import("@/utils/cardBills");
const { isBillOverdue } = await import("@/utils/accounts/isBillOverdue");
const { OVERDUE_LOOKBACK_MONTHS } = await import("@/utils/computeDueBills");
const { inEffectTransactions } = await import("@/utils/reversals/inEffectTransactions");
const { round } = await import("@/utils/round");
const { billPaidOn } = await import("@/utils/accounts/billPaidOn");
const { statementBand } = await import("@/utils/accounts/statementBand");
const { statementRowLabel } = await import("@/utils/accounts/statementRowLabel");
const { upcomingInstallmentRows } = await import("@/utils/accounts/upcomingInstallmentRows");
const { creditBarSegments } = await import("@/utils/accounts/creditBarSegments");
const { paymentLookup } = await import("@/utils/accounts/paymentLookup");
const { isPayoffCharge } = await import("@/utils/expenses/installments/isPayoffCharge");
const { activeInstallmentPlans } = await import("@/utils/expenses/installments/activeInstallmentPlans");
const { installmentProgress } = await import("@/utils/expenses/installments/installmentProgress");
const { billedCycleState, statementOfCharge } = await import("@/utils/expenses/installments/billedCycleState");
const { monthKey } = await import("@/utils/monthKey");
const { formatAmount } = await import("@/utils/formatAmount");
const { colors } = await import("@/constants/theme");
const { at, acct, txn, ovr, world } = await import("./card-world.mjs");

// Statement-cycle grouping (card-installments-p1, A48–A53): the windows tile the calendar, every cycle's bill is the
// app's own cardBillsFor over every `today` window and ledger shape, and the pinned oracles hold. Made-up data only.
// card-installments-p2 (A75/A76, `p2-stmt-` rows): band totals and states, D11 gap cycles, P8 carriedIn, billPaidOn
// against a naive replay (R7), upcoming installment rows, the payoff row label and the credit bar. Round 2: D27 overdue
// "₱X paid · N days late", expenseTitle row titles, `today`-gated upcoming rows, and statementOfCharge / billedCycleState
// over real statements (`p2-stmt-cycle`).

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
const timeOf = (date) => (date === null ? null : date.getTime());
const sumAmounts = (rows) => round(rows.reduce((sum, { amount }) => sum + amount, 0), 2);

// R7 oracle: replay the bill over every prefix of the card's credit rows (compareCardTxns order), the empty prefix
// first, with `now` = the prefix's last row. The first prefix that reads paid names the row that paid it; a bill that
// already reads paid on the empty prefix (₱0) was paid by no row → null.
const billPaidOnNaive = ({ account, transactions, billOverrides, bill }) => {
  const own = transactions.filter((row) => row.accountId === account.id);
  const credits = own.filter((row) => row.amount < 0).sort(compareCardTxns);
  const others = own.filter((row) => row.amount >= 0);
  for (let n = 0; n <= credits.length; n++) {
    const prefix = credits.slice(0, n);
    const now = n === 0 ? new Date(0) : new Date(prefix[n - 1].createdAt);
    const [replayed] = cardBillsFor({ accounts: [account], transactions: [...others, ...prefix], billOverrides, year: bill.year, month: bill.month, now });
    if (replayed?.isPaid) {
      return n === 0 ? null : now;
    }
  }
  return null;
};

// The statement-band rules (A42–A44, statement-band spec), read off the cycle's bill and isBillOverdue, never off the
// band. Tone "positive" is BandHeader's mint (A32); its accent is the `paid` token.
// A8: a bill is overdue on a band only inside #198's lookback: its due month is at most OVERDUE_LOOKBACK_MONTHS before
// `today`'s calendar month (openCardBills' window); an older unpaid bill has no Payment due or Home row, so no red band.
const isOverdueInLookback = ({ year, month }, bill, today) =>
  year * 12 + month >= today.getFullYear() * 12 + today.getMonth() - OVERDUE_LOOKBACK_MONTHS && isBillOverdue(bill, today);
const dayCount = (count) => `${count} ${count === 1 ? "day" : "days"}`;
const bandFields = (band) => [band.subtitle, band.subtitleTone, band.icon, band.accent, band.rightCaption, band.isCollapsedByDefault, band.canOpenBill];
const expectedBand = (cycle, paidOn, today) => {
  const { bill } = cycle;
  if (cycle.isCurrentOpen) {
    return [`Cuts off ${dayjs(cycle.cutoff).format("MMM D")}`, "neutral", "clock", colors.textSecondary, "So far", false, false];
  }
  if (bill.amount === 0) {
    return ["Nothing due", "neutral", "credit-card", colors.textSecondary, undefined, bill.isPaid, true];
  }
  if (bill.isPaid) {
    return [paidOn === null ? "Paid" : `Paid ${dayjs(paidOn).format("MMM D")}`, "positive", "check-circle", colors.paid, undefined, true, true];
  }
  const isTypedOff = !bill.isEstimate && Math.abs(bill.estimate - bill.amount) >= 0.005;
  const rightCaption = isTypedOff ? `Typed · est. ${formatAmount(bill.estimate)}` : cycle.carriedIn > 0 ? `${formatAmount(cycle.carriedIn)} carried in` : undefined;
  const daysToDue = dayjs(cycle.dueDate).startOf("day").diff(dayjs(today).startOf("day"), "day");
  // D27: a part-paid bill leads with what's paid, overdue or not.
  const paidSoFar = bill.paid > 0 ? `${formatAmount(bill.paid)} paid` : null;
  if (isOverdueInLookback(cycle, bill, today)) {
    const daysLate = `${dayCount(-daysToDue)} late`;
    return [paidSoFar === null ? daysLate : `${paidSoFar} · ${daysLate}`, "negative", "alert-triangle", colors.overdue, rightCaption, false, true];
  }
  // Past due but not overdue (beyond the lookback): the date alone, never a negative "in N days".
  const dueOn = dayjs(cycle.dueDate).format("MMM D");
  const dueIn = daysToDue === 0 ? "today" : `in ${dayCount(daysToDue)}`;
  const dueSuffix = daysToDue < 0 ? "" : ` · ${dueIn}`;
  const subtitle = paidSoFar !== null ? `${paidSoFar} · due ${daysToDue < 0 ? dueOn : dueIn}` : `Due ${dueOn}${dueSuffix}`;
  return [subtitle, "neutral", "credit-card", colors.secondary, rightCaption, false, true];
};

// "Work Laptop" paid off early: 12 months from Dec 2026, capped at Feb 2027 (its payoff month), Feb marked paid.
const LAPTOP_PAID_OFF = {
  id: "laptop",
  name: "Work Laptop",
  category: "Electronics",
  amount: null,
  dueDay: 25,
  recurrence: "monthly",
  status: "unpaid",
  isVariable: false,
  reminderDaysBefore: null,
  createdAt: at(2026, 10, 20).toISOString(),
  paidDate: null,
  startYear: 2026,
  startMonth: 11,
  endYear: 2027,
  endMonth: 1,
  accountId: "card",
  installmentMonths: 12,
  installmentTotal: 24000,
};
const LAPTOP_STATUSES = { [monthKey("laptop", 2027, 1)]: "paid" };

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
  // D11: the unpaid typed Dec statement carries its ₱2,500 into Jan and Feb 2027, which have no rows: gap cycles.
  check("A52 cycles", cycles.map((cycle) => [cycle.year, cycle.month]), [[2027, 2], [2027, 1], [2027, 0], [2026, 11]]);
  const byKey = new Map(cycles.map((cycle) => [cycle.key, cycle]));
  const dec = byKey.get("2026-11");
  const mar = byKey.get("2027-2");
  // Jan (due Jan 25) is overdue on Feb 22; Feb (due Feb 25) is not yet.
  for (const [key, isOverdue] of [["2027-0", true], ["2027-1", false]]) {
    const gap = byKey.get(key);
    check(`A52 ${key} gap cycle [amount, carriedIn, txns, isOverdue]`, [gap.bill.amount, gap.carriedIn, gap.txns, gap.isOverdue], [2500, 2500, [], isOverdue]);
  }
  check("A52 Dec 2026 bill.amount", dec.bill.amount, 2500);
  check("A52 Dec 2026 bill.isEstimate", dec.bill.isEstimate, false);
  check("A52 Dec 2026 bill.estimate", dec.bill.estimate, 0);
  check("A52 Dec 2026 bill.paid", dec.bill.paid, 0);
  check("A52 Dec 2026 bill.remaining", dec.bill.remaining, 2500);
  check("A52 Dec 2026 isOverdue", dec.isOverdue, true);
  check("A52 Dec 2026 txns", dec.txns, []);
  check("A52 Dec 2026 carriedIn (oldest cycle)", dec.carriedIn, 0);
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

// ---------- a payment stamped later on `today` counts in its statement's band, one stamped tomorrow does not ----------
// `today` is the card page's start-of-day. The Feb 2027 statement (Jan 6 – Feb 5, due Feb 25) is closed and 33 days late
// on Mar 10; the band must read what the bill sheet reads for the same day, which counts every row up to the day's end.
{
  const S = acct("s", { statementDay: 5, dueDay: 25, createdAt: at(2026, 9, 1, 9).toISOString() });
  const today = at(2027, 2, 10, 0);
  const evening = at(2027, 2, 10, 21);
  const charge = txn("c1", "s", "payment", 1000, at(2027, 0, 20));
  const scenario = (payment) => {
    const ledger = [charge, payment];
    const transactions = inEffectTransactions(ledger);
    const cycles = groupCardStatements({ account: S, ledger, transactions, billOverrides: [], today });
    const feb = cycles.find((cycle) => cycle.key === "2027-1");
    const [sheetBill] = cardBillsFor({ accounts: [S], transactions, billOverrides: [], year: 2027, month: 1, now: evening });
    return { cycles, feb, sheetBill, band: statementBand(feb, null, today) };
  };

  const full = scenario(txn("p1", "s", "transfer", -1000, at(2027, 2, 10, 12, 4)));
  check("p3-stmt-today full payment: band bill reads paid", [full.feb.bill.paid, full.feb.bill.remaining, full.feb.bill.isPaid], [1000, 0, true]);
  check("p3-stmt-today full payment: band is not overdue", full.feb.isOverdue, false);
  check("p3-stmt-today full payment: band subtitle reads Paid, not days late", full.band.subtitle, "Paid");
  check("p3-stmt-today full payment: band bill = the bill sheet's", billFields(full.feb.bill), billFields(full.sheetBill));
  const paymentBand = full.cycles.find((cycle) => ids(cycle.txns).includes("p1"));
  check("p3-stmt-today full payment: paymentsTotal of the band holding the row", paymentBand.paymentsTotal, 1000);
  check("p3-stmt-today full payment: billPaidOn names the payment", timeOf(billPaidOn({ account: S, transactions: [charge, txn("p1", "s", "transfer", -1000, at(2027, 2, 10, 12, 4))], billOverrides: [], bill: full.feb.bill })), at(2027, 2, 10, 12, 4).getTime());

  const part = scenario(txn("p2", "s", "transfer", -400, at(2027, 2, 10, 12, 4)));
  check("p3-stmt-today part payment: paid so far in the band bill", [part.feb.bill.paid, part.feb.bill.remaining, part.feb.bill.isPaid], [400, 600, false]);
  check("p3-stmt-today part payment: band bill = the bill sheet's", billFields(part.feb.bill), billFields(part.sheetBill));
  check("p3-stmt-today part payment: band subtitle leads with what is paid", part.band.subtitle.startsWith(`${formatAmount(400)} paid`), true);
  check("p3-stmt-today part payment: still overdue", part.feb.isOverdue, true);

  const tomorrow = scenario(txn("p3", "s", "transfer", -1000, at(2027, 2, 11, 0, 0, 1)));
  check("p3-stmt-tomorrow: a row stamped after today is not counted", [tomorrow.feb.bill.paid, tomorrow.feb.bill.remaining, tomorrow.feb.bill.isPaid], [0, 1000, false]);
  check("p3-stmt-tomorrow: the band still reads overdue", tomorrow.feb.isOverdue, true);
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
const checkInactive = (id, { account, ledger, billOverrides, today, keys, dropped, droppedRows, gaps = [] }) => {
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
  // P8: the oldest emitted cycle carries nothing in, even when a dropped (inactive) month's row sits in its estimate.
  check(`p2-stmt-carry ${id}: oldest cycle carriedIn 0`, cycles[cycles.length - 1]?.carriedIn, 0);
  for (const key of gaps) {
    const gap = cycles.find((cycle) => cycle.key === key);
    check(`p2-stmt-gap ${id}: ${key} is a gap cycle [txns, bills > 0]`, [gap?.txns, (gap?.bill.amount ?? 0) > 0], [[], true]);
  }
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
// D11: 2026-11 (due 2026-12-25, before archivedAt) has no rows but still bills the unpaid ₱400, so it shows as a gap cycle.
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
  keys: ["2026-11", "2026-10"],
  dropped: ["2027-1", "2027-2"],
  gaps: ["2026-11"],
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
  // D8: the payoff charge is a +amount card payment row tagged with the plan's capped end month, dated inside Feb's window.
  "payoff charge": (feb) => ({
    card: [
      txn("payoff", "card", "payment", 20000, dayjs(feb.startDate).add(5, "day").hour(10).toDate(), {
        expenseId: "laptop",
        cycleYear: 2027,
        cycleMonth: 1,
        category: "Electronics",
        note: "Early payoff",
      }),
    ],
    bpi: [],
    overrides: [],
  }),
  // Jan's ₱425.75 settled by two untagged payments after its cut-off, Feb's ₱466.75 by a flagged Adjust after its
  // cut-off: billPaidOn must name the second payment and the Adjust.
  "settles in full": (feb) => {
    const jan = dayjs(feb.startDate).subtract(1, "day");
    return {
      card: [
        txn("jan-pay-1", "card", "transfer", -200, jan.add(1, "day").hour(10).toDate(), { transferId: "x4" }),
        txn("jan-pay-2", "card", "transfer", -225.75, jan.add(3, "day").hour(10).toDate(), { transferId: "x5" }),
        txn("feb-adj", "card", "adjust", -466.75, dayjs(feb.cutoff).add(1, "day").hour(11).toDate(), { isStatementAware: true }),
      ],
      bpi: [
        txn("jan-pay-1-from", "bpi", "transfer", -200, jan.add(1, "day").hour(10).toDate(), { transferId: "x4" }),
        txn("jan-pay-2-from", "bpi", "transfer", -225.75, jan.add(3, "day").hour(10).toDate(), { transferId: "x5" }),
      ],
      overrides: [],
    };
  },
  // P8 carry-over: Nov 2026 typed ₱3,000 with nothing logged (Dec 2026 then bills it as a D11 gap cycle), Jan 2027
  // typed ₱9,000 over a few hundred logged; neither is paid, so each shortfall flows into the next statement.
  "carry-over": () => ({ card: [], bpi: [], overrides: [ovr("card", 2026, 10, 3000), ovr("card", 2027, 0, 9000)] }),
  // A Nov 2026 charge paid early in its own cycle: Dec 2026 is a gap month that bills ₱0, so it stays hidden.
  "paid-off gap": (feb, { statementDay, dueDay }) => {
    const nov = statementWindow(statementDay, dueDay, 2026, 10);
    const when = dayjs(nov.startDate).add(3, "day").hour(10).toDate();
    return {
      card: [
        txn("grocery", "card", "payment", 800, dayjs(nov.startDate).add(2, "day").hour(10).toDate(), { category: "Corner Grocery" }),
        txn("nov-pay", "card", "transfer", -800, when, { cycleYear: 2026, cycleMonth: 10, transferId: "x3" }),
      ],
      bpi: [txn("nov-pay-from", "bpi", "transfer", -800, when, { transferId: "x3" })],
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
let gapsShown = 0;
let gapsHidden = 0;
let paidOnCompared = 0;
let paidOnDated = 0;
let settledSeen = 0;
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
      const shape = shapeOf(feb, { statementDay, dueDay });
      // A third account's rows come first in the ledger, in every shape.
      const ledger = [txn("bpi-in", "bpi", "income", 50000, at(2027, 0, 3)), ...shape.bpi, ...boundaryCharges(windows), ...shape.card];
      const transactions = inEffectTransactions(ledger);
      const billOverrides = shape.overrides;
      const cycles = groupCardStatements({ account: card, ledger, transactions, billOverrides, today });
      const app = world({ accounts: [BPI, card], rows: transactions, overrides: billOverrides, now: today });
      const billOf = ({ year, month }) => cardBillsFor({ accounts: [card], transactions, billOverrides, year, month, now: today })[0];
      // The card's in-effect rows whose day lands in this cycle's window.
      const rowsOf = (cycle) =>
        transactions.filter((row) => {
          if (row.accountId !== "card") {
            return false;
          }
          const due = dueMonthOf(statementDay, dueDay, new Date(row.createdAt));
          return due.year === cycle.year && due.month === cycle.month;
        });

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
      // D11: between the oldest emitted month and max(today's due month, the newest), a gap month (no rows, no override,
      // not today's) shows only while it bills a balance.
      const gapMonths = [];
      if (active.length > 0) {
        const indexOf = ({ year, month }) => year * 12 + month;
        const emitted = active.map(indexOf);
        const newest = Math.max(indexOf(dueMonthOf(statementDay, dueDay, today)), ...emitted);
        for (let index = Math.min(...emitted); index <= newest; index++) {
          const due = { year: Math.floor(index / 12), month: index % 12 };
          if (months.has(keyOf(due.year, due.month))) {
            continue;
          }
          const bill = billOf(due);
          if (bill === undefined) {
            continue;
          }
          if (bill.amount > 0) {
            gapMonths.push(due);
            gapsShown++;
          } else {
            gapsHidden++;
          }
        }
      }
      const expectedKeys = [...active, ...gapMonths]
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
          return [cycle.key, isOverdueInLookback(cycle, bill, today), isBillTbd(bill), !dayjs(cycle.cutoff).isBefore(today, "day")];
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
          const rows = rowsOf(cycle);
          return [cycle.key, sumPositive(rows), sumCredits(rows)];
        })
      );

      // ---- card-installments-p2 (A75/A76) ----
      check(
        `p2-stmt-gap ${id}: gap cycles are empty and bill > 0`,
        cycles.filter((cycle) => !months.has(cycle.key)).map((cycle) => [cycle.key, cycle.txns.length, cycle.bill.amount > 0]),
        expectedKeys.filter((key) => !months.has(key)).map((key) => [key, 0, true])
      );

      const paidOns = new Map(cycles.map((cycle) => [cycle.key, billPaidOn({ account: card, transactions, billOverrides, bill: cycle.bill })]));
      const bands = cycles.map((cycle) => statementBand(cycle, paidOns.get(cycle.key), today));
      // D8: no band subtitle prints a negative count ("in -151 days").
      check(`D8 ${id}: no band subtitle has a negative day count`, bands.filter((band) => /-\d.* day/.test(band.subtitle)).map((band) => band.subtitle), []);
      // A47 / D12: a closed band shows the CardBill; the current band shows its charges so far, credits left out.
      check(
        `p2-stmt-total ${id}: band total = CardBill.amount (closed) / Σ charges (current)`,
        cycles.map((cycle, i) => [cycle.key, bands[i].total]),
        cycles.map((cycle) => [cycle.key, cycle.isCurrentOpen ? sumPositive(rowsOf(cycle)) : app.bill("card", cycle.year, cycle.month).amount])
      );
      check(
        `p2-stmt-band ${id}: subtitle / tone / icon / accent / right caption / collapsed / opens bill`,
        cycles.map((cycle, i) => [cycle.key, bandFields(bands[i])]),
        cycles.map((cycle) => [cycle.key, expectedBand(cycle, paidOns.get(cycle.key), today)])
      );

      // R7: the bounded candidate replay names the same instant as the naive every-prefix replay, for every paid bill.
      const paidCycles = cycles.filter((cycle) => cycle.bill.isPaid);
      const naive = paidCycles.map((cycle) => [cycle.key, timeOf(billPaidOnNaive({ account: card, transactions, billOverrides, bill: cycle.bill }))]);
      check(`p2-stmt-paidon ${id}: billPaidOn = naive prefix replay`, paidCycles.map((cycle) => [cycle.key, timeOf(paidOns.get(cycle.key))]), naive);
      paidOnCompared += naive.length;
      paidOnDated += naive.filter(([, time]) => time !== null).length;

      // P8 carriedIn: 0 on the oldest cycle; elsewhere the balance from before the window (the card's ledger with each
      // typed statement's unlogged part, read through world()), and with the rows the estimate counts it makes the estimate.
      const cardRows = app.ledger("card");
      const countedOf = (cycle) =>
        sumAmounts(rowsOf(cycle).filter((row) => !paysBillEarly(row, { statementDay, dueDay, year: cycle.year, month: cycle.month })));
      check(`p2-stmt-carry ${id}: oldest cycle carriedIn 0`, cycles[cycles.length - 1]?.carriedIn ?? 0, 0);
      const carried = cycles.slice(0, -1);
      check(
        `p2-stmt-carry ${id}: carriedIn = balance before the window`,
        carried.filter((cycle) => cycle.bill.estimate > 0).map((cycle) => [cycle.key, cycle.carriedIn]),
        carried
          .filter((cycle) => cycle.bill.estimate > 0)
          .map((cycle) => [cycle.key, Math.max(0, sumAmounts(cardRows.filter((row) => new Date(row.createdAt) < cycle.startDate)))])
      );
      check(
        `p2-stmt-carry ${id}: carriedIn + Σ counted rows = estimate`,
        carried.filter((cycle) => cycle.carriedIn > 0).map((cycle) => [cycle.key, round(cycle.carriedIn + countedOf(cycle), 2)]),
        carried.filter((cycle) => cycle.carriedIn > 0).map((cycle) => [cycle.key, cycle.bill.estimate])
      );
      if (shapeName === "carry-over") {
        const byKey = new Map(cycles.map((cycle) => [cycle.key, cycle]));
        // Dec 2026 bills Nov's unlogged ₱3,000 (gap); Jan carries it in; Feb carries in all of Jan's typed ₱9,000.
        check(
          `p2-stmt-carry ${id}: typed shortfalls flow in [Dec gap amount, Jan carriedIn, Feb carriedIn]`,
          [byKey.get("2026-11")?.bill.amount, byKey.get("2027-0")?.carriedIn, byKey.get("2027-1")?.carriedIn],
          [app.unlogged("card", "2026-10")?.amount, 3000, 9000]
        );
      }
      if (shapeName === "settles in full") {
        // Whichever of Jan / Feb reads paid at `today` was flipped by the second payment / the flagged Adjust.
        const flips = { "2027-0": "jan-pay-2", "2027-1": "feb-adj" };
        const settled = cycles.filter((cycle) => cycle.key in flips && cycle.bill.isPaid);
        check(
          `p2-stmt-paidon ${id}: the flipping row's createdAt`,
          settled.map((cycle) => [cycle.key, timeOf(paidOns.get(cycle.key))]),
          settled.map((cycle) => [cycle.key, new Date(ledger.find((row) => row.id === flips[cycle.key]).createdAt).getTime()])
        );
        settledSeen += settled.length;
      }
      if (shapeName === "paid-off gap") {
        check(`p2-stmt-gap ${id}: the ₱0 Dec 2026 gap stays hidden`, cycles.some((cycle) => cycle.key === "2026-11"), false);
      }
      if (shapeName === "payoff charge") {
        // The payoff row sits in the band of its stamped date and reads as the payoff (D17), never as a payment.
        const holder = cycles.find((cycle) => cycle.txns.some((row) => row.id === "payoff"));
        const row = holder?.txns.find((entry) => entry.id === "payoff");
        const due = dueMonthOf(statementDay, dueDay, new Date(row?.createdAt ?? 0));
        const isPayoff = row !== undefined && isPayoffCharge(row, LAPTOP_PAID_OFF, LAPTOP_STATUSES);
        check(
          `p2-stmt-payoff ${id}: band of its date, isPayoffCharge, label`,
          [holder?.key, isPayoff, row && statementRowLabel(row, { expense: LAPTOP_PAID_OFF, isBillPayment: false, isPayoff, isReversal: false })],
          [keyOf(due.year, due.month), true, { title: "Work Laptop", meta: "3 to 12 of 12 · paid off early" }]
        );
      }
    }
  }
}
const shapeCount = Object.keys(SHAPES).length;
check(
  `A50 sweep covers ${CARDS.length} cards × ${Object.keys(TODAYS).length} todays × ${shapeCount} shapes (${combinations} combinations)`,
  combinations,
  CARDS.length * Object.keys(TODAYS).length * shapeCount
);
console.log(`A50 combinations: ${combinations}`);
// The sweep's new rows bite: gap months both shown and hidden, and paid bills with a real paying row.
check("p2-stmt-gap sweep saw shown and hidden gap months", [gapsShown > 0, gapsHidden > 0], [true, true]);
check("p2-stmt-paidon sweep compared dated paid bills", [paidOnCompared > 0, paidOnDated > 0, settledSeen > 0], [true, true, true]);
console.log(`p2 sweep: ${gapsShown} gap cycles shown, ${gapsHidden} hidden; billPaidOn = naive on ${paidOnCompared} paid bills (${paidOnDated} dated)`);

// ---------- p2-stmt-board: the band copy on the board (Section B), on a 15th cut-off / 5th due card ----------
// Windows: Dec 2026 bill Oct 16 – Nov 15 (due Dec 5), Jan 2027 Nov 16 – Dec 15 (due Jan 5), Feb 2027 Dec 16 – Jan 15.
const COBALT = acct("cobalt", { name: "Cobalt Rewards Card", statementDay: 15, dueDay: 5 });
const COBALT_DAYS = { statementDay: 15, dueDay: 5 };
const bandsOf = ({ rows, overrides = [], today }) => {
  const ledger = [txn("bpi-in", "bpi", "income", 50000, at(2026, 9, 2)), ...rows];
  const transactions = inEffectTransactions(ledger);
  const cycles = groupCardStatements({ account: COBALT, ledger, transactions, billOverrides: overrides, today });
  return new Map(
    cycles.map((cycle) => {
      const paidOn = billPaidOn({ account: COBALT, transactions, billOverrides: overrides, bill: cycle.bill });
      const band = statementBand(cycle, paidOn, today);
      return [cycle.key, { cycle, paidOn, band }];
    })
  );
};
const boardFields = ({ band }) => [band.label, band.caption, band.total, ...bandFields(band)];
{
  const decCharge = txn("dec-c", "cobalt", "payment", 1200, at(2026, 10, 1), { category: "Corner Grocery" });
  const decPay = txn("dec-p", "cobalt", "transfer", -1200, at(2026, 11, 4));
  const janCharge = txn("jan-c", "cobalt", "payment", 10988.41, at(2026, 10, 20), { category: "Electronics Store" });
  const janPay = txn("jan-p", "cobalt", "transfer", -5000, at(2026, 11, 20));
  const febCharge = txn("feb-c", "cobalt", "payment", 650, at(2026, 11, 22), { category: "Dining Spot" });
  const typedJan = [ovr("cobalt", 2027, 0, 12000)];
  const today = at(2026, 11, 31);
  const bands = bandsOf({ rows: [decCharge, decPay, janCharge, janPay, febCharge], overrides: typedJan, today });
  check("p2-stmt-board keys", [...bands.keys()], ["2027-1", "2027-0", "2026-11"]);
  // Current: charges so far (₱650), the −₱5,000 payment in this window left out.
  check("p2-stmt-board current", boardFields(bands.get("2027-1")), [
    "Dec 16 – Jan 15", "February bill", 650, "Cuts off Jan 15", "neutral", "clock", colors.textSecondary, "So far", false, false,
  ]);
  check("p2-stmt-board open typed, part-paid", boardFields(bands.get("2027-0")), [
    "Nov 16 – Dec 15", "January bill", 12000, "₱5,000.00 paid · due in 5 days", "neutral", "credit-card", colors.secondary,
    "Typed · est. ₱10,988.41", false, true,
  ]);
  check("p2-stmt-board paid", boardFields(bands.get("2026-11")), [
    "Oct 16 – Nov 15", "December bill", 1200, "Paid Dec 4", "positive", "check-circle", colors.paid, undefined, true, true,
  ]);
  check("p2-stmt-board paid, no date", statementBand(bands.get("2026-11").cycle, null, today).subtitle, "Paid");

  const unpaid = bandsOf({ rows: [decCharge, decPay, janCharge, febCharge], overrides: typedJan, today });
  check("p2-stmt-board open, nothing paid", unpaid.get("2027-0").band.subtitle, "Due Jan 5 · in 5 days");
}
{
  // Jan 2027 typed ₱2,400 with nothing logged, Feb's window ₱5,000 + ₱3,588.41: Feb's estimate ₱10,988.41 carries ₱2,400 in.
  const rows = [
    txn("feb-c1", "cobalt", "payment", 5000, at(2026, 11, 20), { category: "Electronics Store" }),
    txn("feb-c2", "cobalt", "payment", 3588.41, at(2027, 0, 10), { category: "Cloud Streaming" }),
  ];
  const bands = bandsOf({ rows, overrides: [ovr("cobalt", 2027, 0, 2400)], today: at(2027, 0, 31) });
  check("p2-stmt-board carried-in keys", [...bands.keys()], ["2027-2", "2027-1", "2027-0"]);
  check("p2-stmt-board carried in", boardFields(bands.get("2027-1")), [
    "Dec 16 – Jan 15", "February bill", 10988.41, "Due Feb 5 · in 5 days", "neutral", "credit-card", colors.secondary,
    "₱2,400.00 carried in", false, true,
  ]);
  check("p2-stmt-board overdue", boardFields(bands.get("2027-0")), [
    "Nov 16 – Dec 15", "January bill", 2400, "26 days late", "negative", "alert-triangle", colors.overdue, "Typed · est. ₱0.00", false, true,
  ]);
  check("p2-stmt-board carriedIn [oldest Jan, Feb]", [bands.get("2027-0").cycle.carriedIn, bands.get("2027-1").cycle.carriedIn], [0, 2400]);
}
{
  // D27: Jan 2027 bill (₱10,988.41 charged Nov 20) with ₱5,000 paid Dec 20, still short on Jan 31 → paid so far leads.
  const rows = [
    txn("od-c", "cobalt", "payment", 10988.41, at(2026, 10, 20), { category: "Electronics Store" }),
    txn("od-p", "cobalt", "transfer", -5000, at(2026, 11, 20)),
  ];
  const jan = bandsOf({ rows, today: at(2027, 0, 31) }).get("2027-0");
  check("p2-stmt-board overdue, part-paid", [jan.cycle.bill.paid, ...boardFields(jan)], [
    5000, "Nov 16 – Dec 15", "January bill", 10988.41, "₱5,000.00 paid · 26 days late", "negative", "alert-triangle", colors.overdue,
    undefined, false, true,
  ]);
}
{
  // D8: a closed unpaid bill past its due date but beyond the overdue lookback (Jan 2027 bill, due Jan 5; on Jun 15 the
  // window is the Mar–Jul due months) is a plain closed statement that reads its due date, never "in -N days".
  const charge = txn("lb-c", "cobalt", "payment", 10988.41, at(2026, 10, 20), { category: "Electronics Store" });
  const part = txn("lb-p", "cobalt", "transfer", -5000, at(2026, 11, 20));
  const today = at(2027, 5, 15);
  const unpaid = bandsOf({ rows: [charge], today });
  const partPaid = bandsOf({ rows: [charge, part], today });
  for (const [name, bands, subtitle] of [
    ["unpaid", unpaid, "Due Jan 5"],
    ["part-paid", partPaid, "₱5,000.00 paid · due Jan 5"],
  ]) {
    const jan = bands.get("2027-0");
    check(`D8 beyond the lookback, ${name}: not overdue, the due date alone, neutral, credit-card, secondary accent`, [jan.cycle.isOverdue, jan.cycle.bill.isPaid, jan.band.subtitle, jan.band.subtitleTone, jan.band.icon, jan.band.accent], [
      false, false, subtitle, "neutral", "credit-card", colors.secondary,
    ]);
    check(`D8 beyond the lookback, ${name}: Feb (4 months back) is not overdue either, Mar (the window's oldest) is, 102 days late`, [
      bands.get("2027-1").cycle.isOverdue,
      bands.get("2027-2").cycle.isOverdue,
      bands.get("2027-2").band.subtitle.endsWith("102 days late"),
    ], [false, true, true]);
  }
  check("D8 beyond the lookback, Feb unpaid: Due Feb 5 (no count)", unpaid.get("2027-1").band.subtitle, "Due Feb 5");
}
{
  // A charge refunded inside its own window: the Dec 2026 bill is ₱0 → "Nothing due", collapsed, no paid date.
  const rows = [
    txn("nd-c", "cobalt", "payment", 300, at(2026, 10, 1), { category: "Transit Pass" }),
    txn("nd-r", "cobalt", "transfer", -300, at(2026, 10, 3)),
  ];
  const nothing = bandsOf({ rows, today: at(2026, 11, 31) }).get("2026-11");
  check("p2-stmt-board nothing due [paidOn, fields]", [nothing.paidOn, boardFields(nothing)], [
    null,
    ["Oct 16 – Nov 15", "December bill", 0, "Nothing due", "neutral", "credit-card", colors.textSecondary, undefined, true, true],
  ]);
}

// ---------- p2-stmt-paidon: the row that flips isPaid (Dec 2026 bill, ₱1,000 charged Nov 1) ----------
{
  const charge = txn("c", "cobalt", "payment", 1000, at(2026, 10, 1), { category: "Electronics Store" });
  const paidOnOf = (rows, overrides = []) => {
    const transactions = [txn("bpi-in", "bpi", "income", 50000, at(2026, 9, 2)), charge, ...rows];
    const [bill] = cardBillsFor({ accounts: [COBALT], transactions, billOverrides: overrides, year: 2026, month: 11, now: at(2026, 11, 31) });
    const bounded = billPaidOn({ account: COBALT, transactions, billOverrides: overrides, bill });
    const naive = billPaidOnNaive({ account: COBALT, transactions, billOverrides: overrides, bill });
    return [timeOf(bounded), timeOf(naive)];
  };
  const both = (date) => [date.getTime(), date.getTime()];
  check(
    "p2-stmt-paidon untagged post-cut-off payments → the second",
    paidOnOf([txn("p1", "cobalt", "transfer", -400, at(2026, 10, 20)), txn("p2", "cobalt", "transfer", -600, at(2026, 10, 25))]),
    both(at(2026, 10, 25))
  );
  check(
    "p2-stmt-paidon early-tagged transfer in its own cycle",
    paidOnOf([txn("e", "cobalt", "transfer", -1000, at(2026, 10, 10), { cycleYear: 2026, cycleMonth: 11, transferId: "x9" })]),
    both(at(2026, 10, 10))
  );
  check(
    "p2-stmt-paidon flagged Adjust after the cut-off",
    paidOnOf([txn("a", "cobalt", "adjust", -1000, at(2026, 10, 22), { isStatementAware: true })]),
    both(at(2026, 10, 22))
  );
  check(
    "p2-stmt-paidon flagged Adjust in its own cycle, typed bill",
    paidOnOf([txn("a", "cobalt", "adjust", -1000, at(2026, 10, 12), { isStatementAware: true })], [ovr("cobalt", 2026, 11, 1000)]),
    both(at(2026, 10, 12))
  );
  check("p2-stmt-paidon unpaid → null", paidOnOf([txn("p1", "cobalt", "transfer", -400, at(2026, 10, 20))]), [null, null]);
  // Size: 200 ₱1 filler charges in the window, three candidate credits after the cut-off; the third pays ₱1,200.
  const fillers = Array.from({ length: 200 }, (_, i) =>
    txn(`f${String(i).padStart(3, "0")}`, "cobalt", "payment", 1, dayjs(at(2026, 9, 16, 8)).add(i * 3, "hour").toDate())
  );
  check(
    "p2-stmt-paidon 200 fillers + 3 candidates → the third",
    paidOnOf([
      ...fillers,
      txn("k1", "cobalt", "transfer", -50, at(2026, 10, 18)),
      txn("k2", "cobalt", "transfer", -100, at(2026, 10, 21)),
      txn("k3", "cobalt", "transfer", -1050, at(2026, 10, 28)),
    ]),
    both(at(2026, 10, 28))
  );
}

// ---------- p2-stmt-upcoming: a plan's next unbilled month, keyed by the band of its DUE month ----------
const planOf = (extra) => ({
  ...LAPTOP_PAID_OFF,
  startYear: 2027,
  startMonth: 0,
  endYear: 2027,
  endMonth: 11,
  ...extra,
});
for (const [statementDay, dueDay] of CARDS) {
  const tag = tagOf(statementDay, dueDay);
  const card = acct("card", { statementDay, dueDay });
  const laptop = planOf({ dueDay });
  const tablet = planOf({ id: "tablet", name: "Tablet", dueDay, startMonth: 1, endYear: 2027, endMonth: 6, installmentMonths: 6, installmentTotal: 6000 });
  const otherCard = planOf({ id: "speaker", name: "Speaker", dueDay, accountId: "other" });
  const chair = planOf({ id: "chair", name: "Desk Chair", dueDay, startYear: 2026, startMonth: 11, endYear: 2027, endMonth: 0, installmentMonths: 2, installmentTotal: 3000 });
  const gym = { ...planOf({ id: "gym", name: "Gym", dueDay, amount: 1500, endYear: null, endMonth: null }), installmentMonths: null, installmentTotal: null };
  const paid = [
    ["laptop", 2027, 0, 2000],
    ["chair", 2026, 11, 1500],
    ["chair", 2027, 0, 1500],
  ];
  const rows = paid.map(([expenseId, year, month, amount]) =>
    txn(`pay-${expenseId}-${month}`, "card", "payment", amount, at(year, month, 2), { expenseId, cycleYear: year, cycleMonth: month })
  );
  const ledger = {
    monthStatuses: Object.fromEntries(paid.map(([expenseId, year, month]) => [monthKey(expenseId, year, month), "paid"])),
    monthAmounts: Object.fromEntries(paid.map(([expenseId, year, month, amount]) => [monthKey(expenseId, year, month), amount])),
    monthPaidAts: {},
    getPayments: paymentLookup(rows),
  };
  const plans = activeInstallmentPlans([laptop, tablet, otherCard, chair, gym], "card", (expense) => installmentProgress(expense, ledger));
  const upcoming = upcomingInstallmentRows(plans, card);
  // Jan 2027 is billed for the laptop, so both plans' next month is Feb 2027: the band whose statement holds Feb's cut-off.
  const cutoff = statementWindow(statementDay, dueDay, 2027, 1).cutoff;
  const band = dueMonthOf(statementDay, dueDay, cutoff);
  const rowsOfUpcoming = (byKey) =>
    Object.entries(byKey).map(([key, entries]) => [key, entries.map(({ expense, cycle, chargeDate }) => [expense.name, keyOf(cycle.year, cycle.month), ymd(chargeDate)])]);
  const febRows = [[keyOf(band.year, band.month), [["Tablet", "2027-1", ymd(cutoff)], ["Work Laptop", "2027-1", ymd(cutoff)]]]];
  check(`p2-stmt-upcoming ${tag}: keys, plans, charge dates`, rowsOfUpcoming(upcoming), febRows);

  // With `today` (A42) only the open statement's band gets rows. "Monitor" starts Mar 2027, after Feb's statement.
  const monitor = planOf({ id: "monitor", name: "Monitor", dueDay, startMonth: 2, installmentMonths: 10, installmentTotal: 10000 });
  const withMonitor = activeInstallmentPlans([laptop, tablet, otherCard, chair, gym, monitor], "card", (expense) => installmentProgress(expense, ledger));
  const febWindow = statementWindow(statementDay, dueDay, 2027, 1);
  for (const [when, today] of [["first day", febWindow.startDate], ["cut-off", febWindow.cutoff]]) {
    check(
      `p2-stmt-upcoming ${tag} today = Feb statement's ${when}: paid prefix → row unchanged, later plan → none`,
      rowsOfUpcoming(upcomingInstallmentRows(withMonitor, card, dayjs(today).hour(12).toDate())),
      febRows
    );
  }
  // Today on Mar's statement: Feb is a skipped unpaid month for Laptop and Tablet → no row; Monitor's first month is due.
  const marWindow = statementWindow(statementDay, dueDay, 2027, 2);
  check(
    `p2-stmt-upcoming ${tag} today = Mar statement: skipped earlier month → no row`,
    rowsOfUpcoming(upcomingInstallmentRows(withMonitor, card, dayjs(marWindow.startDate).hour(12).toDate())),
    [["2027-2", [["Monitor", "2027-2", ymd(marWindow.cutoff)]]]]
  );
  check(`p2-stmt-upcoming ${tag} today on a card without billing days → {}`, upcomingInstallmentRows(withMonitor, { ...card, statementDay: null }, febWindow.cutoff), {});
}

// ---------- p2-stmt-label: the payoff row reads as the payoff, an ordinary plan payment as its month ----------
{
  const label = (row, expense = LAPTOP_PAID_OFF) => {
    const isPayoff = isPayoffCharge(row, expense, LAPTOP_STATUSES);
    return [isPayoff, statementRowLabel(row, { expense, isBillPayment: false, isPayoff, isReversal: false })];
  };
  const planRow = (id, amount, month, extra = {}) =>
    txn(id, "card", "payment", amount, at(2027, month, 2), { expenseId: "laptop", cycleYear: 2027, cycleMonth: month, category: "Electronics", ...extra });
  check("p2-stmt-label payoff row", label(planRow("payoff", 20000, 1, { note: "Early payoff" })), [
    true,
    { title: "Work Laptop", meta: "3 to 12 of 12 · paid off early" },
  ]);
  check("p2-stmt-label ordinary plan payment", label(planRow("jan", 2000, 0)), [false, { title: "Work Laptop", meta: "Electronics · 2 of 12" }]);
  // Structural, never the note (D17): an "Early payoff" note on an earlier month is still an ordinary payment.
  check("p2-stmt-label note alone is not a payoff", label(planRow("jan-note", 2000, 0, { note: "Early payoff" })), [
    false,
    { title: "Work Laptop", meta: "Electronics · 2 of 12" },
  ]);
  const dining = { ...LAPTOP_PAID_OFF, id: "dining", name: "Dining Spot", amount: 650, installmentMonths: null, installmentTotal: null, endYear: null, endMonth: null };
  check(
    "p2-stmt-label another bill's payment in the payoff month",
    label(txn("din", "card", "payment", 650, at(2027, 1, 3), { expenseId: "dining", cycleYear: 2027, cycleMonth: 1, category: "Food" }), dining),
    [false, { title: "Dining Spot", meta: "Food" }]
  );

  // h23: the title is expenseTitle — the typed Name lives in `notes` (trimmed), then the legacy `name`, then the category.
  const titled = (expense, name, notes) => ({ ...expense, name, notes });
  const diningRow = txn("din", "card", "payment", 650, at(2027, 1, 3), { expenseId: "dining", cycleYear: 2027, cycleMonth: 1, category: "Food" });
  const titles = (name, notes) => [
    label(diningRow, titled({ ...dining, category: "Food" }, name, notes)),
    label(planRow("jan", 2000, 0), titled(LAPTOP_PAID_OFF, name, notes)),
    label(planRow("payoff", 20000, 1, { note: "Early payoff" }), titled(LAPTOP_PAID_OFF, name, notes)),
  ].map(([isPayoff, { title }]) => [isPayoff, title]);
  check("p2-stmt-label title from notes, name empty [one-off, plan, payoff]", titles("", "  Office Desk Lamp  "), [
    [false, "Office Desk Lamp"],
    [false, "Office Desk Lamp"],
    [true, "Office Desk Lamp"],
  ]);
  check("p2-stmt-label notes win over a legacy name", titles("Old Name", "Office Desk Lamp"), [
    [false, "Office Desk Lamp"],
    [false, "Office Desk Lamp"],
    [true, "Office Desk Lamp"],
  ]);
  check("p2-stmt-label blank notes → name", titles(" Old Name ", "   "), [
    [false, "Old Name"],
    [false, "Old Name"],
    [true, "Old Name"],
  ]);
  check("p2-stmt-label no notes, no name → category", titles("", null), [
    [false, "Food"],
    [false, "Electronics"],
    [true, "Electronics"],
  ]);
}

// ---------- p2-stmt-cycle: a billed plan month reads its state off the real statement its charge landed on (h48 F1) ----------
{
  // statementOfCharge over every card × day, Nov 2026 – Apr 2027: the statement is the window that holds the charge day
  // (statementWindow tiling, not billForPurchase), and the bill is the card's own even when another card is listed first.
  const mismatches = [];
  let days = 0;
  for (const [statementDay, dueDay] of CARDS) {
    const card = acct("card", { statementDay, dueDay });
    const decoy = acct("decoy", { statementDay, dueDay });
    const transactions = [
      txn("bpi-in", "bpi", "income", 50000, at(2026, 9, 2)),
      ...[10, 11, 0, 1, 2, 3].map((month, i) => txn(`c${i}`, "card", "payment", 1000 + 100 * i, at(month < 6 ? 2027 : 2026, month, 12))),
      ...[10, 11, 0, 1, 2, 3].map((month, i) => txn(`d${i}`, "decoy", "payment", 777, at(month < 6 ? 2027 : 2026, month, 12))),
      txn("pay", "card", "transfer", -1000, at(2027, 0, 20)),
    ];
    const getCardBills = (year, month) => cardBillsFor({ accounts: [decoy, card], transactions, billOverrides: [], year, month, now: at(2027, 5, 1) });
    const windows = Array.from({ length: 10 }, (_, i) => {
      const due = dayjs(new Date(2026, 10 + i, 1));
      return { year: due.year(), month: due.month(), ...statementWindow(statementDay, dueDay, due.year(), due.month()) };
    });
    for (let day = dayjs(at(2026, 10, 1)); day.isBefore(at(2027, 4, 1)); day = day.add(1, "day")) {
      days++;
      const window = windows.find((w) => inWindow(day, w));
      const own = getCardBills(window.year, window.month).find((bill) => bill.account.id === "card");
      const got = statementOfCharge(card, day.toISOString(), getCardBills);
      const actual = [ymd(got.dueDate), got.statement?.account.id, billFields(got.statement)];
      const expected = [ymd(window.dueDate), "card", billFields(own)];
      if (show(actual) !== show(expected)) {
        mismatches.push([tagOf(statementDay, dueDay), day.format("YYYY-MM-DD"), actual, expected]);
      }
    }
  }
  check(`p2-stmt-cycle statementOfCharge = the window holding the charge day, own card's bill (${days} card-days)`, mismatches.slice(0, 3), []);

  const chargeIso = at(2026, 10, 20).toISOString();
  const onlyDecoy = () => [{ account: acct("decoy"), isPaid: false }];
  check(
    "p2-stmt-cycle statementOfCharge null [no card, no statement day, no due day, no charge]; no bill for the card → statement undefined",
    [
      statementOfCharge(undefined, chargeIso, onlyDecoy),
      statementOfCharge({ ...COBALT, statementDay: null }, chargeIso, onlyDecoy),
      statementOfCharge({ ...COBALT, dueDay: null }, chargeIso, onlyDecoy),
      statementOfCharge(COBALT, null, onlyDecoy),
      (({ dueDate, statement }) => [ymd(dueDate), statement])(statementOfCharge(COBALT, chargeIso, onlyDecoy)),
    ],
    [null, null, null, null, ["2027-01-05", undefined]]
  );

  // "Work Laptop" month 2 of 12, charged ₱2,000 on Nov 20 → the Jan 2027 statement (Nov 16 – Dec 15), due Jan 5. paidOn
  // comes from billPaidOn of a paid statement, as InstallmentScheduleList does.
  const CYCLE = { number: 2, totalMonths: 12, paidAt: at(2026, 11, 2).toISOString() };
  const stateOf = ({ rows = [], today, card = COBALT, chargeAt = chargeIso, isPayoff = false, cycle = CYCLE }) => {
    const transactions = [
      txn("bpi-in", "bpi", "income", 50000, at(2026, 9, 2)),
      txn("laptop-2", "cobalt", "payment", 2000, at(2026, 10, 20), { expenseId: "laptop", category: "Electronics Store" }),
      ...rows,
    ];
    const getCardBills = (year, month) => cardBillsFor({ accounts: [COBALT], transactions, billOverrides: [], year, month, now: today });
    const statement = statementOfCharge(card, chargeAt, getCardBills)?.statement;
    const paidOn = statement?.isPaid ? billPaidOn({ account: COBALT, transactions, billOverrides: [], bill: statement }) : null;
    return billedCycleState({ cycle, card, chargeAt, getCardBills, paidOn, isPayoff, today });
  };
  const look = (icon, tone, meta, caption = "Charged Nov 20") => ({ icon, tone, meta, caption });
  const payDec20 = (amount) => [txn("pay", "cobalt", "transfer", -amount, at(2026, 11, 20))];
  check("p2-stmt-cycle billed, statement open", stateOf({ today: at(2026, 11, 31) }), look("credit-card", "accent", "2 of 12 · due Jan 5"));
  check("p2-stmt-cycle on the due day still open", stateOf({ today: at(2027, 0, 5) }).meta, "2 of 12 · due Jan 5");
  check("p2-stmt-cycle overdue", stateOf({ today: at(2027, 0, 31) }), look("alert-triangle", "negative", "2 of 12 · 26 days late"));
  check("p2-stmt-cycle one day late", stateOf({ today: at(2027, 0, 6) }).meta, "2 of 12 · 1 day late");
  check("p2-stmt-cycle part-paid statement stays overdue", stateOf({ rows: payDec20(500), today: at(2027, 0, 31) }), look("alert-triangle", "negative", "2 of 12 · 26 days late"));
  check("p2-stmt-cycle statement paid → its paid day", stateOf({ rows: payDec20(2000), today: at(2027, 0, 31) }), look("check-circle", "positive", "2 of 12 · paid Dec 20"));
  check(
    "p2-stmt-cycle payoff keeps the statement's look, swaps the state text",
    stateOf({ today: at(2027, 0, 31), isPayoff: true, cycle: { ...CYCLE, number: 3 } }),
    look("alert-triangle", "negative", "3 to 12 of 12 · paid off early")
  );
  check(
    "p2-stmt-cycle a card without a statement day → paid on the cycle's paidAt",
    stateOf({ today: at(2027, 0, 31), card: { ...COBALT, statementDay: null } }),
    look("check-circle", "positive", "2 of 12 · paid Dec 2")
  );
  check(
    "p2-stmt-cycle no charge row → paid on paidAt, no caption; no paidAt → paid",
    [stateOf({ today: at(2027, 0, 31), chargeAt: null }), stateOf({ today: at(2027, 0, 31), chargeAt: null, cycle: { ...CYCLE, paidAt: null } }).meta],
    [look("check-circle", "positive", "2 of 12 · paid Dec 2", null), "2 of 12 · paid"]
  );
  check(
    "p2-stmt-cycle a charge stamped after today reads Charges, on the next statement",
    stateOf({ today: at(2026, 11, 10), chargeAt: at(2026, 11, 16).toISOString() }),
    look("credit-card", "accent", "2 of 12 · due Feb 5", "Charges Dec 16")
  );
}

// ---------- p2-stmt-bar: two segments (owed, held) that never go negative and fit the limit ----------
{
  check("p2-stmt-bar pinned 120,000 owed + 24,000 held of 480,000", creditBarSegments({ balance: 120000, hold: 24000, limit: 480000 }), {
    owed: 0.25,
    held: 0.05,
    usedRatio: 0.3,
    available: 336000,
    isOverLimit: false,
  });
  check("p2-stmt-bar no limit", creditBarSegments({ balance: 900, hold: 100, limit: null }), {
    owed: 0,
    held: 0,
    usedRatio: 0,
    available: null,
    isOverLimit: false,
  });
  const bad = [];
  let cases = 0;
  for (const limit of [480000, 1000, 0]) {
    for (const balance of [-500, 0, 250, 1000, 470000, 480000, 500000]) {
      for (const hold of [0, 250, 2000, 24000, 600000]) {
        cases++;
        const bar = creditBarSegments({ balance, hold, limit });
        const tag = `L${limit} B${balance} H${hold}`;
        const owedAmount = Math.max(0, balance);
        const fits = limit > 0 && owedAmount + hold <= limit;
        const problems = [
          bar.owed < 0 || bar.held < 0 ? "negative segment" : null,
          bar.owed + bar.held > 1 + 1e-12 ? "segments exceed the bar" : null,
          bar.available !== round(limit - balance - hold, 2) ? `available ${bar.available}` : null,
          bar.isOverLimit !== balance + hold > limit ? "isOverLimit" : null,
          fits && round(bar.held * limit, 2) !== hold ? `held ${bar.held} ≠ hold` : null,
          fits && round(bar.owed * limit, 2) !== owedAmount ? `owed ${bar.owed} ≠ balance` : null,
          // Owed + held + what's free fill the limit exactly when the card owes something.
          fits && balance >= 0 && round(bar.owed * limit + bar.held * limit + bar.available, 2) !== limit ? "segments + available ≠ limit" : null,
          !fits && (owedAmount > 0 || hold > 0) && round(bar.owed + bar.held, 9) !== 1 ? "over the limit, the bar is not full" : null,
        ].filter(Boolean);
        if (problems.length > 0) {
          bad.push(`${tag}: ${problems.join(", ")}`);
        }
      }
    }
  }
  check(`p2-stmt-bar ${cases} limit × balance × hold cases`, bad, []);
}

console.log(`card-statements-check: ${passed} passed, ${failures.length} failed`);
if (failures.length > 0) {
  console.log(`failed: ${failures.join(", ")}`);
  process.exit(1);
}
