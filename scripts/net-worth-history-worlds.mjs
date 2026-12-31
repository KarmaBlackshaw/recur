import dayjs from "dayjs";

// Not a check: scripts/net-worth-history-check.mjs imports this after registering the `@/` resolve hook, which the
// repo utils below need. All data is made up and every random choice comes from `mulberry32`, so runs are reproducible.
const { accountBalances } = await import("../utils/accounts/accountBalances.ts");
const { accountsNetWorth } = await import("../utils/accounts/accountsNetWorth.ts");
const { isBillCard } = await import("../utils/accounts/isBillCard.ts");
const { billDates } = await import("../utils/cardBills.ts");
const { lentTotal } = await import("../utils/loans/lentTotal.ts");
const { loanSummaries } = await import("../utils/loans/loanSummaries.ts");
const { combineNetWorth } = await import("../utils/netWorth/combineNetWorth.ts");
const { buildReversal } = await import("../utils/reversals/buildReversal.ts");
const { inEffectTransactions } = await import("../utils/reversals/inEffectTransactions.ts");

// ---------- fixtures ----------

export const at = (y, m, d, h = 10, min = 0, s = 0) => new Date(y, m, d, h, min, s);

export function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeAccount(id, extra = {}) {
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
    createdAt: at(2026, 0, 1, 9).toISOString(),
    ...extra,
  };
}

export function makeCard(id, extra = {}) {
  return makeAccount(id, { type: "credit", statementDay: 5, dueDay: 29, creditLimit: 480000, ...extra });
}

export function makeTxn(id, accountId, kind, amount, when, extra = {}) {
  return {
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
    isStatementAware: false,
    createdAt: when.toISOString(),
    ...extra,
  };
}

export function makeLoan(id, extra = {}) {
  const lentAt = extra.lentAt ?? at(2026, 0, 10).toISOString();
  return {
    id,
    borrower: id,
    principal: 1000,
    accountId: "cash",
    lentAt,
    interest: { type: "none" },
    note: null,
    createdAt: lentAt,
    revertedAt: null,
    photos: [],
    ...extra,
  };
}

export function makeReversal(original, when, id) {
  return { id, ...buildReversal(original, when.toISOString()) };
}

// The one composition both oracles share: balances → accounts net worth, loan summaries → lent, combined. Callers pick
// the loans (`replayPoint` keeps loans reverted after its date, `heroNetWorth` only the unreverted ones).
function composeNetWorth({ accounts, transactions, billOverrides, loans, today }) {
  return combineNetWorth(
    accountsNetWorth(accounts, accountBalances({ accounts, transactions, billOverrides })),
    lentTotal(loans, loanSummaries({ loans, transactions, today }))
  );
}

// The independent per-date answer, built only from the live pipeline (what the contexts run for "today") on the facts
// dated up to `ms`.
export function replayPoint(world, ms, day) {
  const rows = world.ledger.filter((t) => dayjs(t.createdAt).valueOf() <= ms);
  const transactions = inEffectTransactions(rows);
  const cards = new Map(world.accounts.filter(isBillCard).map((account) => [account.id, account]));
  const billOverrides = world.billOverrides.filter((o) => {
    const card = cards.get(o.accountId);
    return card != null && dayjs(billDates(card.statementDay, card.dueDay, o.year, o.month).cutoff).endOf("day").valueOf() <= ms;
  });
  const live = world.loans.filter(
    (loan) => dayjs(loan.lentAt).valueOf() <= ms && !(loan.revertedAt != null && dayjs(loan.revertedAt).valueOf() <= ms)
  );
  return composeNetWorth({ accounts: world.accounts, transactions, billOverrides, loans: live, today: day });
}

// What the Accounts net worth card shows for a world, composed the way the app does and the single copy the checks use:
// `AccountContext` (`transactions = inEffectTransactions(state.ledger)`, `accountBalances({ accounts, transactions,
// billOverrides })`, `accountsNetWorth`), `LoanContext` (`activeLoans`, the loans with `revertedAt == null`, and
// `loanSummaries({ loans: activeLoans, transactions, today })`) and `utils/useNetWorth.ts`
// (`combineNetWorth(netWorth, lentTotal(loans, summaries))`).
export function heroNetWorth({ accounts, ledger, billOverrides, loans, today }) {
  const transactions = inEffectTransactions(ledger);
  const active = loans.filter((loan) => loan.revertedAt == null);
  return composeNetWorth({ accounts, transactions, billOverrides, loans: active, today });
}

// ---------- seeded generation ----------

const LOAN_TYPES = ["none", "fixed", "percent_once", "monthly_principal", "monthly_balance"];

function createDice(random) {
  const int = (lo, hi) => lo + Math.floor(random() * (hi - lo + 1));
  return {
    int,
    chance: (p) => random() < p,
    pick: (list) => list[int(0, list.length - 1)],
    money: (lo, hi) => int(lo * 100, hi * 100) / 100,
    // Whole seconds, so two rows can share a millisecond.
    between: (from, to) => new Date(from.getTime() + 1000 * Math.floor((random() * Math.max(0, to.getTime() - from.getTime())) / 1000)),
  };
}

const plusDays = (date, days) => dayjs(date).add(days, "day").toDate();
const lastBefore = (todayDate) => new Date(dayjs(todayDate).startOf("day").valueOf() - 1000);
const cutoffEnd = (card, { year, month }) => dayjs(billDates(card.statementDay, card.dueDay, year, month).cutoff).endOf("day");
const byTime = (x, y) => Date.parse(x.createdAt) - Date.parse(y.createdAt);

// The due month of the statement whose cycle holds `when` (its cut-off is the first one on or after that day).
function cycleOf(card, when) {
  const month = dayjs(when).startOf("month");
  for (let offset = -1; ; offset++) {
    const due = month.add(offset, "month");
    if (cutoffEnd(card, { year: due.year(), month: due.month() }).valueOf() >= when.getTime()) {
      return { year: due.year(), month: due.month() };
    }
  }
}

function createLedger() {
  const rows = [];
  const groups = new Map();
  const reversed = new Set();
  const early = [];
  let count = 0;
  const nextId = (prefix) => `${prefix}${++count}`;

  const add = (accountId, kind, amount, when, extra = {}) => {
    const row = makeTxn(nextId("t"), accountId, kind, amount, when, extra);
    rows.push(row);
    if (row.transferId != null) {
      groups.set(row.transferId, [...(groups.get(row.transferId) ?? []), row]);
    }
    return row;
  };
  // Same shape as the app's transfer: a leg out of `from`, a leg into `to` (negative when `to` is a card), an optional fee.
  const transfer = (from, to, amount, when, { tag = {}, fee = 0 } = {}) => {
    const transferId = nextId("x");
    const legs = [
      add(from.id, "transfer", -amount, when, { transferId }),
      add(to.id, "transfer", to.type === "credit" ? -amount : amount, when, { transferId, ...tag }),
    ];
    if (fee > 0) {
      legs.push(add(from.id, "fee", -fee, when, { transferId }));
    }
    return legs;
  };
  const reverse = (original, when) => {
    if (reversed.has(original.id)) {
      return;
    }
    reversed.add(original.id);
    rows.push(makeReversal(original, when, nextId("r")));
  };
  const reverseAll = (originals, when) => {
    for (const original of originals) {
      reverse(original, when);
    }
  };
  const groupOf = (row) => (row.transferId == null ? [row] : groups.get(row.transferId));
  return { rows, reversed, early, add, transfer, reverse, reverseAll, groupOf };
}

function createContext(dice, accounts, todayDate) {
  const last = lastBefore(todayDate);
  const pool = accounts.map((account) => ({
    account,
    from: new Date(account.createdAt),
    to: account.archivedAt ? new Date(account.archivedAt) : last,
  }));
  return {
    dice,
    ledger: createLedger(),
    todayDate,
    last,
    pool,
    funding: pool.filter(({ account }) => account.type !== "credit"),
    billable: pool.filter(({ account }) => isBillCard(account)),
  };
}

const latest = (...dates) => new Date(Math.max(...dates.map((d) => d.getTime())));
const earliest = (...dates) => new Date(Math.min(...dates.map((d) => d.getTime())));

function addOpening({ dice, ledger }, { account, from }) {
  const owed = account.type === "credit";
  ledger.add(account.id, "adjust", owed ? dice.money(500, 15000) : dice.money(1000, 30000), from);
}

// `mode`: "early" pays the statement whose cycle holds the date, "late" the one before it, "none" is untagged.
function addCardPayment(ctx, mode, card = ctx.dice.pick(ctx.billable)) {
  const { dice, ledger } = ctx;
  const source = dice.pick(ctx.funding);
  const when = dice.between(latest(card.from, source.from), earliest(card.to, source.to));
  const cycle = cycleOf(card.account, when);
  const paid = mode === "late" ? dayjs(new Date(cycle.year, cycle.month - 1, 1)) : dayjs(new Date(cycle.year, cycle.month, 1));
  const tag = mode === "none" ? {} : { cycleYear: paid.year(), cycleMonth: paid.month() };
  const rows = ledger.transfer(source.account, card.account, dice.money(100, 6000), when, { tag });
  if (mode === "early") {
    ledger.early.push({ rows, card: card.account, cycle, when });
  }
}

const EVENT_BANDS = [["income", 28], ["interest", 33], ["spend", 63], ["transfer", 75], ["cardPayment", 90], ["adjust", 100]];

// `room` is how many rows may still be added; under 3 only single-row events run, so a volume world lands on its count.
function addEvent(ctx, room = Infinity) {
  const { dice, ledger, pool, funding } = ctx;
  const roll = dice.int(1, 100);
  let [kind] = EVENT_BANDS.find(([, top]) => roll <= top);
  if (room < 3 && (kind === "transfer" || kind === "cardPayment")) {
    kind = "spend";
  }
  switch (kind) {
    case "income": {
      const { account, from, to } = dice.pick(funding);
      ledger.add(account.id, "income", dice.money(200, 9000), dice.between(from, to));
      break;
    }
    case "interest": {
      const { account, from, to } = dice.pick(funding);
      const isTax = dice.chance(0.5);
      ledger.add(account.id, isTax ? "tax" : "interest", isTax ? -dice.money(1, 40) : dice.money(1, 200), dice.between(from, to));
      break;
    }
    case "spend": {
      const { account, from, to } = dice.pick(pool);
      const amount = dice.money(20, 4000);
      ledger.add(account.id, "payment", account.type === "credit" ? amount : -amount, dice.between(from, to));
      break;
    }
    case "transfer": {
      const from = dice.pick(funding);
      const to = dice.pick(funding.filter((entry) => entry !== from));
      const when = dice.between(latest(from.from, to.from), earliest(from.to, to.to));
      ledger.transfer(from.account, to.account, dice.money(100, 8000), when, { fee: dice.chance(0.4) ? dice.money(5, 50) : 0 });
      break;
    }
    case "cardPayment":
      addCardPayment(ctx, dice.pick(["early", "early", "late", "none"]));
      break;
    default: {
      const { account, from, to } = dice.pick(pool);
      const amount = dice.money(10, 3000) * (dice.chance(0.5) ? 1 : -1);
      ledger.add(account.id, "adjust", amount, dice.between(from, to), { isStatementAware: isBillCard(account) && dice.chance(0.5) });
    }
  }
}

function addLoan(ctx, { id, interest, principal, lentAt, lender, payTo, accountId, dateOnly = false, repayments }) {
  const { dice, ledger, last } = ctx;
  const loan = makeLoan(id, {
    principal,
    accountId,
    interest,
    lentAt: dateOnly ? dayjs(lentAt).format("YYYY-MM-DD") : lentAt.toISOString(),
  });
  if (lender != null) {
    const sign = isBillCard(lender.account) ? 1 : -1;
    ledger.add(lender.account.id, "loan_out", sign * principal, lentAt, { loanId: id });
  }
  const dates = Array.from({ length: repayments.count }, () => dice.between(plusDays(lentAt, 1), last)).sort((x, y) => x - y);
  for (const when of dates) {
    const [lo, hi] = repayments.pct;
    const amount = dice.chance(repayments.overpay) ? Math.round(principal * 130) / 100 : Math.round(principal * dice.int(lo, hi)) / 100;
    ledger.add(payTo.account.id, "loan_in", amount, when, { loanId: id });
  }
  return loan;
}

// Reverted at an instant no earlier than any row of the loan, with a reversal for every row still in effect then.
function revertLoans({ dice, ledger, last }, loans) {
  for (const loan of loans) {
    const own = ledger.rows.filter((row) => row.loanId === loan.id);
    const lastRow = Math.max(...own.map((row) => Date.parse(row.createdAt)));
    const when = dice.between(new Date(lastRow), last);
    loan.revertedAt = when.toISOString();
    ledger.reverseAll(
      own.filter((row) => row.kind !== "reversal"),
      when
    );
  }
}

// Fills reversals up to `count` in total. `groups` reverses both legs of a transfer, as the app does.
function reverseRandomly({ dice, ledger, last }, count, { eligible, groups }) {
  const originals = ledger.rows.filter((row) => row.kind !== "reversal" && eligible(row));
  for (let attempts = 0; ledger.reversed.size < count && attempts < count * 50; attempts++) {
    const original = dice.pick(originals);
    const when = new Date(Math.min(last.getTime(), Date.parse(original.createdAt) + 1000 * dice.int(60, 86400 * 20)));
    ledger.reverseAll(groups ? ledger.groupOf(original) : [original], when);
  }
}

// The reversal kinds a seeded fill rarely lands on: same-ms, across a statement's cut-off, a held early payment
// reversed inside its own cycle, and loan repayments.
function reverseSpecial(ctx) {
  const { dice, ledger, last, billable } = ctx;
  const open = (matches) => ledger.rows.filter((row) => row.kind !== "reversal" && !ledger.reversed.has(row.id) && matches(row));

  for (let i = 0, n = dice.int(1, 3); i < n; i++) {
    const original = dice.pick(open((row) => row.loanId == null));
    ledger.reverseAll(ledger.groupOf(original), new Date(Date.parse(original.createdAt) - 1000));
  }

  const cardOf = (row) => billable.find(({ account }) => account.id === row.accountId)?.account;
  const cutoffOf = (row) => cutoffEnd(cardOf(row), cycleOf(cardOf(row), new Date(row.createdAt))).valueOf();
  const crossing = open((row) => row.loanId == null && cardOf(row) != null && cutoffOf(row) + 172800000 <= last.getTime());
  for (let i = 0, n = crossing.length === 0 ? 0 : dice.int(1, 3); i < n; i++) {
    const original = dice.pick(crossing);
    ledger.reverseAll(ledger.groupOf(original), new Date(cutoffOf(original) + dice.pick([0, 1, 1000, 3600000, 172800000])));
  }

  for (let i = 0, n = Math.min(ledger.early.length, dice.int(1, 3)); i < n; i++) {
    const { rows, card, cycle, when } = dice.pick(ledger.early);
    ledger.reverseAll(rows, dice.between(when, earliest(cutoffEnd(card, cycle).toDate(), last)));
  }

  for (let i = 0, n = dice.int(1, 2); i < n; i++) {
    const repayments = open((row) => row.kind === "loan_in");
    if (repayments.length > 0) {
      const original = dice.pick(repayments);
      ledger.reverse(original, new Date(Date.parse(original.createdAt) + 1000 * dice.int(3600, 86400 * 40)));
    }
  }
}

// Typed statements on about half the cycles (and on most cycles of an early payment), plus a cut-off after `today`.
function makeOverrides({ dice, ledger, billable, todayDate }) {
  const byKey = new Map();
  const put = (account, { year, month }, amount) => {
    byKey.set(`${account.id}:${year}:${month}`, { accountId: account.id, year, month, amount });
  };
  const typed = () => (dice.chance(0.1) ? 0 : dice.money(100, 15000));

  for (const { card, cycle } of ledger.early) {
    if (dice.chance(0.7)) {
      put(card, cycle, typed());
    }
  }
  const lastDue = dayjs(todayDate).startOf("month").add(1, "month");
  for (const { account, from } of billable) {
    for (let due = dayjs(from).startOf("month"); !due.isAfter(lastDue); due = due.add(1, "month")) {
      const cycle = { year: due.year(), month: due.month() };
      if (!byKey.has(`${account.id}:${cycle.year}:${cycle.month}`) && dice.chance(0.5)) {
        put(account, cycle, typed());
      }
    }
  }
  const { account } = billable[0];
  for (let offset = -1; ; offset++) {
    const due = dayjs(todayDate).startOf("month").add(offset, "month");
    const cycle = { year: due.year(), month: due.month() };
    if (cutoffEnd(account, cycle).isAfter(dayjs(todayDate).endOf("day"))) {
      put(account, cycle, dice.money(100, 15000));
      break;
    }
  }
  return [...byKey.values()];
}

const billDays = (dice, isCrossed) => {
  if (isCrossed) {
    const statementDay = dice.int(12, 27);
    return { statementDay, dueDay: statementDay - dice.pick([0, 3, 7, 11]) };
  }
  return { statementDay: dice.int(3, 12), dueDay: dice.int(20, 27) };
};

const interestOf = (dice, type) => {
  if (type === "none") {
    return { type };
  }
  return type === "fixed" ? { type, amount: dice.money(20, 300) } : { type, rate: dice.pick([1, 1.5, 2, 2.5, 3, 5]) };
};

const finish = (ctx, accounts, billOverrides, loans) => ({
  accounts,
  ledger: [...ctx.ledger.rows].sort(byTime),
  billOverrides,
  loans,
  today: dayjs(ctx.todayDate).format("YYYY-MM-DD"),
});

// ---------- makeWorld ----------

export function makeWorld(seed) {
  const dice = createDice(mulberry32(seed));
  const startMonth = dice.int(0, 3);
  const months = dice.int(14, 20);
  const start = at(2025, startMonth, 1, 9);
  const addedAt = () => plusDays(start, dice.int(0, 45));
  const halfway = () => at(2025, startMonth + Math.floor(months / 2), dice.int(1, 28), 12);

  // Card 0 and 1 differ in kind, so a world with two cards or more always has a statement day on or after its due day.
  const cardDays = Array.from({ length: dice.int(1, 3) }, (_, i) => billDays(dice, (seed + i) % 2 === 0));
  const accounts = [
    makeAccount("cash", { type: "cash", createdAt: start.toISOString() }),
    ...Array.from({ length: dice.int(1, 2) }, (_, i) => makeAccount(`debit${i + 1}`, { createdAt: addedAt().toISOString() })),
    ...cardDays.map((days, i) => makeCard(`card${i + 1}`, { ...days, createdAt: addedAt().toISOString() })),
    makeAccount("nbcard", { type: "credit", creditLimit: 50000, createdAt: addedAt().toISOString() }),
    makeAccount("oldDebit", { archivedAt: halfway().toISOString(), createdAt: start.toISOString() }),
    makeCard("oldCard", { ...billDays(dice, seed % 3 === 0), archivedAt: halfway().toISOString(), createdAt: start.toISOString() }),
  ].map((account, sortOrder) => ({ ...account, sortOrder }));

  // `today` sits one day either side of the first card's statement day and due day, cycling with the seed.
  const { statementDay, dueDay } = cardDays[0];
  const day = [statementDay - 1, statementDay, statementDay + 1, dueDay - 1, dueDay, dueDay + 1][seed % 6];
  const todayDate = at(2025, startMonth + months, Math.min(28, Math.max(1, day)), 12);

  const ctx = createContext(dice, accounts, todayDate);
  const { ledger, pool, billable, funding, last } = ctx;
  const entryOf = (id) => pool.find(({ account }) => account.id === id);
  for (const entry of pool) {
    addOpening(ctx, entry);
  }
  for (let i = 0, n = dice.int(60, 140); i < n; i++) {
    addEvent(ctx);
  }
  for (const entry of billable) {
    addCardPayment(ctx, "early", entry);
    addCardPayment(ctx, "early", entry);
  }
  const archivedCard = entryOf("oldCard");
  ledger.transfer(entryOf("cash").account, archivedCard.account, dice.money(100, 6000), dice.between(plusDays(archivedCard.to, 1), last));

  const lenders = funding.filter(({ account }) => account.archivedAt == null);
  const loans = [];
  const reverted = [];
  const lentWindow = (entry) => dice.between(entry.from, new Date(entry.from.getTime() + 0.6 * (last.getTime() - entry.from.getTime())));
  const repayments = (count) => ({ count, pct: [10, 60], overpay: 0.15 });
  for (let i = 0, n = dice.int(9, 13); i < n; i++) {
    const type = i < 5 ? LOAN_TYPES[i] : dice.pick(LOAN_TYPES);
    const lender = dice.pick(lenders);
    const base = {
      id: `loan${i + 1}`,
      interest: interestOf(dice, type),
      principal: dice.int(10, 300) * 100,
      lentAt: lentWindow(lender),
      lender,
      payTo: lender,
      accountId: lender.account.id,
      repayments: repayments(dice.int(0, 4)),
    };
    // 5 reverted funded, 6 reverted pre-Recur, 7 dangling account, 8 card-funded, 9 pre-Recur and still lent; later loans mix.
    const shape = i < 9 ? i : dice.pick([0, 0, 5, 6, 7, 8, 9]);
    const preRecur = {
      ...base,
      lender: null,
      accountId: null,
      dateOnly: dice.chance(0.5),
      lentAt: dice.chance(0.5) ? at(2024, dice.int(0, 11), dice.int(1, 28)) : base.lentAt,
    };
    let spec = base;
    if (shape === 5) {
      spec = { ...base, repayments: repayments(dice.int(1, 4)) };
    } else if (shape === 6) {
      spec = { ...preRecur, repayments: repayments(dice.int(1, 4)) };
    } else if (shape === 7) {
      spec = { ...base, lender: null, accountId: "gone" };
    } else if (shape === 8) {
      const card = billable[0];
      spec = { ...base, lender: card, payTo: entryOf("cash"), accountId: card.account.id, lentAt: lentWindow(card) };
    } else if (shape === 9) {
      spec = preRecur;
    }
    const loan = addLoan(ctx, spec);
    loans.push(loan);
    if (shape === 5 || shape === 6) {
      reverted.push(loan);
    }
  }

  const soon = () => dice.between(plusDays(todayDate, 1), plusDays(todayDate, 30));
  ledger.add("cash", "income", dice.money(200, 5000), soon());
  ledger.add(billable[0].account.id, "payment", dice.money(20, 2000), soon());
  ledger.add("oldDebit", "payment", -dice.money(20, 2000), soon());
  ledger.add("cash", "loan_in", dice.money(50, 500), soon(), { loanId: loans[0].id });

  reverseSpecial(ctx);
  reverseRandomly(ctx, Math.ceil(ledger.rows.length * 0.1), { eligible: (row) => row.kind !== "loan_out", groups: true });
  revertLoans(ctx, reverted);
  return finish(ctx, accounts, makeOverrides(ctx), loans);
}

// ---------- benchmark worlds ----------

function makeVolumeWorld(seed, { years, rows, reversedShare }) {
  const dice = createDice(mulberry32(seed));
  const start = at(2026 - years, 5, 1, 9);
  const todayDate = at(2026, 5, 15, 12);
  const created = { createdAt: start.toISOString() };
  const accounts = [
    makeAccount("cash", { type: "cash", ...created }),
    makeAccount("debit1", created),
    makeAccount("debit2", created),
    makeAccount("nbcard", { type: "credit", creditLimit: 50000, ...created }),
    makeCard("card1", created),
    makeCard("card2", { statementDay: 25, dueDay: 12, ...created }),
  ].map((account, sortOrder) => ({ ...account, sortOrder }));

  const ctx = createContext(dice, accounts, todayDate);
  const { ledger, pool, last } = ctx;
  const reversals = Math.round(rows * reversedShare);
  for (const entry of pool) {
    addOpening(ctx, entry);
  }

  const lenders = pool.slice(0, 3);
  const loans = [];
  const reverted = [];
  for (let i = 0; i < 30; i++) {
    const lender = lenders[i % 3];
    const loan = addLoan(ctx, {
      id: `loan${i + 1}`,
      interest: interestOf(dice, LOAN_TYPES[i % 5]),
      principal: dice.int(50, 600) * 100,
      lentAt: dice.between(start, new Date(start.getTime() + 0.45 * (last.getTime() - start.getTime()))),
      lender,
      payTo: lender,
      accountId: lender.account.id,
      repayments: { count: 8, pct: [5, 12], overpay: 0 },
    });
    loans.push(loan);
    if (i % 9 === 3) {
      reverted.push(loan);
    }
  }

  while (ledger.rows.length < rows - reversals) {
    addEvent(ctx, rows - reversals - ledger.rows.length);
  }
  revertLoans(ctx, reverted);
  reverseRandomly(ctx, reversals, { eligible: (row) => row.loanId == null, groups: false });
  return finish(ctx, accounts, makeOverrides(ctx), loans);
}

export function makeBenchWorld(seed) {
  return makeVolumeWorld(seed, { years: 5, rows: 6000, reversedShare: 0.01 });
}

export function makeStressWorld(seed) {
  return makeVolumeWorld(seed, { years: 10, rows: 20000, reversedShare: 0.05 });
}
