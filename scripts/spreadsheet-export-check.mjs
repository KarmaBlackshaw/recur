process.env.TZ = "Asia/Manila";

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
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
const { SPREADSHEET_COLUMNS, SPREADSHEET_ROW_TYPE_LABEL } = await import("../constants/spreadsheetExport.ts");
const { summarizePeriodActivity } = await import("../utils/activity/summarizePeriodActivity.ts");
const { categoryRows } = await import("../utils/activity/categoryLine.ts");
const { isInPeriod } = await import("../utils/dateHelpers.ts");
const { round } = await import("../utils/round.ts");
const { inEffectTransactions } = await import("../utils/reversals/inEffectTransactions.ts");
const { buildSpreadsheetRows } = await import("../utils/spreadsheetExport/buildSpreadsheetRows.ts");
const { csvField } = await import("../utils/spreadsheetExport/csvField.ts");
const { exportPeriodLabel } = await import("../utils/spreadsheetExport/exportPeriodLabel.ts");
const { exportPeriodOf } = await import("../utils/spreadsheetExport/exportPeriodOf.ts");
const { exportWindow } = await import("../utils/spreadsheetExport/exportWindow.ts");
const { formatCsvAmount } = await import("../utils/spreadsheetExport/formatCsvAmount.ts");
const { formatCsvDate } = await import("../utils/spreadsheetExport/formatCsvDate.ts");
const { isSpreadsheetExportFile } = await import("../utils/spreadsheetExport/isSpreadsheetExportFile.ts");
const { neutralizeFormula } = await import("../utils/spreadsheetExport/neutralizeFormula.ts");
const { planSpreadsheetExport } = await import("../utils/spreadsheetExport/planSpreadsheetExport.ts");
const { spreadsheetCsv } = await import("../utils/spreadsheetExport/spreadsheetCsv.ts");
const { spreadsheetFileName } = await import("../utils/spreadsheetExport/spreadsheetFileName.ts");
const { writeSpreadsheetFile } = await import("../utils/spreadsheetExport/writeSpreadsheetFile.ts");

let failures = 0;
async function group(name, body) {
  try {
    await body();
    console.log(`PASS ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${name}\n${String(error.message).replace(/^/gm, "    ")}`);
  }
}

const sum = (values) => values.reduce((total, value) => total + value, 0);
const norm = (value) => round(value, 2) + 0;
const total = (rows, ...types) => norm(sum(rows.filter((row) => types.includes(row.type)).map((row) => row.amount)));

function parseCsv(text) {
  const body = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const records = [];
  let record = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;
  let index = 0;
  while (index < body.length) {
    const char = body[index];
    if (quoted) {
      if (char === '"' && body[index + 1] === '"') {
        field += '"';
        index += 2;
      } else if (char === '"') {
        quoted = false;
        closedQuote = true;
        index += 1;
      } else {
        field += char;
        index += 1;
      }
      continue;
    }
    if (closedQuote) {
      assert.ok(char === "," || char === "\r", `a closing quote ends its field, got ${JSON.stringify(char)}`);
      closedQuote = false;
    }
    if (char === '"') {
      assert.equal(field, "", "a quote opens a field only at its start");
      quoted = true;
      index += 1;
    } else if (char === ",") {
      record.push(field);
      field = "";
      index += 1;
    } else if (char === "\r") {
      assert.equal(body[index + 1], "\n", "a CR outside quotes is half of a CRLF");
      record.push(field);
      records.push(record);
      record = [];
      field = "";
      index += 2;
    } else {
      assert.notEqual(char, "\n", "a bare LF outside quotes");
      field += char;
      index += 1;
    }
  }
  assert.equal(quoted, false, "an unterminated quote");
  assert.ok(field === "" && record.length === 0, "the file ends with CRLF");
  return records;
}

const at = (year, month, day, hour = 9, minute = 0) => new Date(year, month, day, hour, minute);
const names = { bpi: "BPI", gcash: "GCash", card: "Visa", savings: "Savings" };
const nameOf = (accountId) => names[accountId] ?? "Deleted account";

let sequence = 0;
const ledger = [];
const txn = (accountId, amount, when, extra = {}) => {
  const row = {
    id: `t${++sequence}`,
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
    createdAt: when.toISOString(),
    ...extra,
  };
  ledger.push(row);
  return row;
};
const reversalOf = (original, when) =>
  txn(original.accountId, -original.amount, when, { kind: "reversal", reversesId: original.id });

const expense = (id, category, recurrence, notes, accountId) => ({ id, name: "", notes, category, recurrence, accountId });
const cycleOf = (year, month) => ({ year, month });
const APRIL = cycleOf(2026, 3);

function paidEntry(spent, effDate, amount, { accountId = "bpi", cycle = null, isCard = false, record = true } = {}) {
  const paidTxn = record
    ? txn(accountId, -amount, effDate, {
        kind: "payment",
        expenseId: spent.id,
        cycleYear: cycle?.year ?? null,
        cycleMonth: cycle?.month ?? null,
      })
    : undefined;
  const refDate = cycle ? new Date(cycle.year, cycle.month, 1) : effDate;
  return { kind: "expense", key: `${spent.id}:${effDate.getTime()}`, expense: spent, refDate, effDate, amount, isCard, paidTxn };
}

const incomeEntry = (accountId, amount, effDate, extra = {}, loan = undefined) => {
  const income = txn(accountId, amount, effDate, { kind: "income", ...extra });
  return { kind: "income", key: income.id, income, loan, effDate, amount };
};

const interestEntry = (gross, tax, effDate) => {
  const interest = txn("savings", gross, effDate, { kind: "interest" });
  if (tax > 0) {
    txn("savings", -tax, effDate, { kind: "tax" });
  }
  return { kind: "interest", key: interest.id, interest, accountName: "Savings", effDate, amount: round(gross - tax, 2), tax };
};

const loanOf = (id, borrower, note, accountId, lentAt) => ({ id, borrower, note, accountId, lentAt: lentAt.toISOString() });
const lentEntry = (loan, effDate, amount) => {
  const loanTxn = txn(loan.accountId, -amount, effDate, { kind: "loan_out", loanId: loan.id });
  return { kind: "loan", key: loanTxn.id, loanTxn, loan, effDate, amount };
};
const repaymentEntry = (id, paidAt, parts, excess) => {
  const payments = parts.map(({ loan, accountId, amount }) => ({
    txn: txn(accountId, amount, paidAt, { kind: "loan_in", loanId: loan.id, repaymentId: id }),
    loan,
    isSettling: false,
  }));
  const principal = round(sum(payments.map(({ txn: paymentTxn }) => paymentTxn.amount)), 2);
  const repayment = {
    id,
    borrower: payments[0].loan.borrower,
    payments,
    excess: excess?.income,
    principal,
    total: round(principal + (excess?.amount ?? 0), 2),
    settledCount: 0,
    paidAt: paidAt.toISOString(),
    accountIds: [],
  };
  return {
    kind: "repayment",
    key: `repayment:${id}`,
    repayment,
    excess,
    effDate: paidAt,
    amount: round(principal + (excess?.amount ?? 0), 2),
  };
};

const old = expense("old", "Shopping", "one-off", "Old purchase", "bpi");
const gym = expense("gym", "Health", "monthly", "Gym", "gcash");
const rent = expense("rent", "Housing", "monthly", "Rent", "bpi");
const groceries = expense("groceries", "Food", "one-off", "Groceries", "bpi");
const internet = expense("internet", "Utilities", "monthly", "Internet", "bpi");
const insurance = expense("insurance", "Insurance", "monthly", "Insurance", "bpi");
const variable = expense("variable", "Utilities", "monthly", "Variable bill", "bpi");
const netflix = expense("netflix", "Entertainment", "monthly", "Netflix", "card");
const laptop = expense("laptop", "Electronics", "one-off", "Laptop", "card");

const paid = [];
const charged = [];
const income = [];
const transfers = [];
const loans = [];

paid.push(paidEntry(old, at(2025, 11, 20), 300));
income.push(incomeEntry("gcash", 100, at(2026, 0, 1, 0, 15), { category: "Gift", note: "New year gift" }));
const loanCleo = loanOf("l3", "Cleo", null, "gcash", at(2026, 2, 2));
loans.push(lentEntry(loanCleo, at(2026, 2, 2), 2000));
income.push(incomeEntry("savings", 75, at(2026, 2, 5), { category: "Transfer", transferId: "gone" }));
income.push(incomeEntry("gcash", 4500, at(2026, 2, 10), { category: "Freelance" }));
paid.push(paidEntry(gym, at(2026, 2, 15), 900, { cycle: cycleOf(2026, 2), record: false }));
loans.push(repaymentEntry("r2", at(2026, 2, 28), [{ loan: loanCleo, accountId: "gcash", amount: 2000 }]));
income.push(interestEntry(12.5, 0, at(2026, 2, 31)));

income.push(incomeEntry("bpi", 30000, at(2026, 3, 1, 0, 30), { category: "Salary", note: "April salary, net" }));
txn("bpi", 5000, at(2026, 3, 1, 8), { kind: "adjust" });
charged.push(paidEntry(netflix, at(2026, 3, 2), 500, { accountId: "card", cycle: APRIL, isCard: true }));
paid.push(paidEntry(rent, at(2026, 3, 3), 8000, { cycle: APRIL }));
paid.push(paidEntry(groceries, at(2026, 3, 5), 1200));
const loanAna = loanOf("l1", "Ana", "Cash advance", "bpi", at(2026, 3, 7));
const loanBen = loanOf("l2", "Ben", null, null, at(2026, 0, 10));
loans.push(lentEntry(loanAna, at(2026, 3, 7), 5000));
charged.push(paidEntry(laptop, at(2026, 3, 8), 3000, { accountId: "card", isCard: true }));
paid.push(paidEntry(internet, at(2026, 3, 10), 500, { cycle: APRIL }));
paid.push(paidEntry(variable, at(2026, 3, 12), 0, { cycle: APRIL, record: false }));
const zeroCycle = paid[paid.length - 1];

const billDay = at(2026, 3, 15);
const billOut = txn("bpi", -4000, billDay, { kind: "transfer", transferId: "tr-bill" });
txn("card", 4000, billDay, { kind: "transfer", transferId: "tr-bill" });
txn("bpi", -15, billDay, { kind: "fee", transferId: "tr-bill", note: "Fee for Visa bill payment" });
paid.push({
  kind: "billPayment",
  key: billOut.id,
  payment: billOut,
  account: { id: "card", name: "Visa" },
  sourceName: "BPI",
  effDate: billDay,
  amount: 4000,
  fee: 15,
});

const transferDay = at(2026, 3, 18);
const transferOut = txn("bpi", -2000, transferDay, { kind: "transfer", transferId: "tr1", note: "Pay, for lunch" });
txn("gcash", 2000, transferDay, { kind: "transfer", transferId: "tr1", note: "Pay, for lunch" });
txn("bpi", -10, transferDay, { kind: "fee", transferId: "tr1", note: "Fee for transfer to GCash" });
txn("gcash", 50, transferDay, { kind: "income", transferId: "tr1", category: "Cashback" });
transfers.push({
  kind: "transfer",
  key: transferOut.id,
  transfer: transferOut,
  fromName: "BPI",
  toName: "GCash",
  effDate: transferDay,
  amount: 2000,
  fee: 10,
  earned: 50,
  earnedCategory: "Cashback",
  earnedAccountName: null,
});

const revertedDay = at(2026, 3, 20);
const revertedLegs = [
  txn("bpi", -800, revertedDay, { kind: "transfer", transferId: "tr2" }),
  txn("gcash", 800, revertedDay, { kind: "transfer", transferId: "tr2" }),
  txn("bpi", -5, revertedDay, { kind: "fee", transferId: "tr2", note: "Fee for transfer to GCash" }),
];
revertedLegs.forEach((leg) => reversalOf(leg, at(2026, 3, 20, 10)));
reversalOf(txn("gcash", -400, at(2026, 3, 21), { kind: "payment", expenseId: "internet", cycleYear: 2026, cycleMonth: 3 }), at(2026, 3, 21, 10));

paid.push(paidEntry(internet, at(2026, 3, 20), 700, { accountId: "gcash", cycle: APRIL }));

const excessEntry = incomeEntry(
  "bpi",
  200,
  at(2026, 3, 22, 14),
  { kind: "income", category: "Overpayment", loanId: "l1", repaymentId: "r1" },
  loanAna
);
income.push(excessEntry);
loans.push(
  repaymentEntry(
    "r1",
    at(2026, 3, 22, 14),
    [
      { loan: loanAna, accountId: "bpi", amount: 1500 },
      { loan: loanBen, accountId: "gcash", amount: 1000 },
    ],
    excessEntry
  )
);
paid.push(paidEntry(insurance, at(2026, 3, 25), 2000, { cycle: cycleOf(2026, 4) }));

const thirdDay = at(2026, 3, 27);
const thirdOut = txn("bpi", -600, thirdDay, { kind: "transfer", transferId: "tr3" });
const thirdIncome = txn("savings", 30, thirdDay, { kind: "income", transferId: "tr3", category: "Cashback" });
const thirdIn = txn("gcash", 600, thirdDay, { kind: "transfer", transferId: "tr3" });
txn("bpi", -6, thirdDay, { kind: "fee", transferId: "tr3", note: "Fee for transfer to GCash" });
transfers.push({
  kind: "transfer",
  key: thirdOut.id,
  transfer: thirdOut,
  fromName: "BPI",
  toName: "GCash",
  effDate: thirdDay,
  amount: 600,
  fee: 6,
  earned: 30,
  earnedCategory: "Cashback",
  earnedAccountName: "Savings",
});
income.push(interestEntry(32.92, 6.59, at(2026, 3, 30)));

const transactions = inEffectTransactions(ledger);
const feed = {
  paid: paid.filter(({ isCard }) => !isCard),
  charged,
  income,
  transfers,
  loans,
};
feed.all = [
  ...feed.paid,
  ...charged,
  ...income.filter(({ key }) => key !== excessEntry.key),
  ...transfers,
  ...loans,
];

const row = (date, type, account, amount, description, category, other) =>
  [date, type, account, amount.toFixed(2), description, category, other].join("|");
const signature = (r) =>
  [formatCsvDate(r.date), r.type, r.account, r.amount.toFixed(2), r.description, r.category, r.other].join("|");
const EXPECTED_ROWS = [
  row("2025-12-20", "expense", "BPI", -300, "Old purchase", "Shopping", ""),
  row("2026-01-01", "income", "GCash", 100, "New year gift", "Gift", ""),
  row("2026-03-02", "loanOut", "GCash", -2000, "Loan", "", "Cleo"),
  row("2026-03-05", "income", "Savings", 75, "Transfer", "Transfer", ""),
  row("2026-03-10", "income", "GCash", 4500, "Freelance", "Freelance", ""),
  row("2026-03-15", "expense", "GCash", -900, "Gym (Mar 2026)", "Health", ""),
  row("2026-03-28", "loanRepayment", "GCash", 2000, "Cleo repaid", "", "Cleo"),
  row("2026-03-31", "interest", "Savings", 12.5, "Interest", "Interest", ""),
  row("2026-04-01", "income", "BPI", 30000, "April salary, net", "Salary", ""),
  row("2026-04-02", "cardCharge", "Visa", -500, "Netflix (Apr 2026)", "Entertainment", ""),
  row("2026-04-03", "expense", "BPI", -8000, "Rent (Apr 2026)", "Housing", ""),
  row("2026-04-05", "expense", "BPI", -1200, "Groceries", "Food", ""),
  row("2026-04-07", "loanOut", "BPI", -5000, "Cash advance", "", "Ana"),
  row("2026-04-08", "cardCharge", "Visa", -3000, "Laptop", "Electronics", ""),
  row("2026-04-10", "expense", "BPI", -500, "Internet (Apr 2026)", "Utilities", ""),
  row("2026-04-15", "cardBillPayment", "BPI", -4000, "Visa bill payment", "", "Visa"),
  row("2026-04-15", "fee", "BPI", -15, "Fee for Visa bill payment", "", "Visa"),
  row("2026-04-18", "transfer", "BPI", -2000, "Pay, for lunch", "", "GCash"),
  row("2026-04-18", "income", "GCash", 50, "Earned on transfer", "Cashback", "BPI"),
  row("2026-04-18", "fee", "BPI", -10, "Fee for transfer to GCash", "", "GCash"),
  row("2026-04-20", "expense", "GCash", -700, "Internet (Apr 2026)", "Utilities", ""),
  row("2026-04-22", "loanRepayment", "BPI", 1500, "Ana repaid", "", "Ana"),
  row("2026-04-22", "loanRepayment", "GCash", 1000, "Ana repaid", "", "Ben"),
  row("2026-04-22", "income", "BPI", 200, "Overpayment", "Overpayment", "Ana"),
  row("2026-04-25", "expense", "BPI", -2000, "Insurance (May 2026)", "Insurance", ""),
  row("2026-04-27", "transfer", "BPI", -600, "Transfer", "", "GCash"),
  row("2026-04-27", "income", "Savings", 30, "Earned on transfer", "Cashback", "BPI"),
  row("2026-04-27", "fee", "BPI", -6, "Fee for transfer to GCash", "", "GCash"),
  row("2026-04-30", "interest", "Savings", 32.92, "Interest", "Interest", ""),
  row("2026-04-30", "taxWithheld", "Savings", -6.59, "Tax withheld", "Interest", ""),
];

const WINDOWS = [
  { name: "month", period: { kind: "month", year: 2026, month: 3 }, prefix: "2026-04" },
  { name: "year", period: { kind: "year", year: 2026 }, prefix: "2026" },
  { name: "all time", period: { kind: "all" }, prefix: "" },
];
const rowsIn = (period) => buildSpreadsheetRows({ feed, transactions, nameOf, isIn: exportWindow(period) });
const sorted = (values) => [...values].sort();

await group("purity: only the four adapters import react, react-native or expo", () => {
  const impure = new Set(["cacheFileSystem.ts", "downloadCsv.ts", "saveSpreadsheet.ts", "useSpreadsheetRows.ts"]);
  const directory = new URL("../utils/spreadsheetExport/", import.meta.url);
  const files = readdirSync(directory).filter((name) => name.endsWith(".ts"));
  assert.ok(files.length >= 12, `found ${files.length} files`);
  for (const file of files.filter((name) => !impure.has(name))) {
    const source = readFileSync(new URL(file, directory), "utf8");
    assert.doesNotMatch(source, /from ["'](react|react-native|expo[^"']*)["']/, `${file} must stay pure`);
  }
});

await group("formatters: local dates, not UTC", () => {
  const justAfterMidnight = new Date(2026, 3, 1, 0, 30);
  assert.equal(justAfterMidnight.toISOString().slice(0, 10), "2026-03-31", "the check runs in Asia/Manila");
  assert.equal(formatCsvDate(justAfterMidnight), "2026-04-01");
  assert.equal(isInPeriod(justAfterMidnight, 2026, 3, "month"), true);
  assert.equal(isInPeriod(justAfterMidnight, 2026, 2, "month"), false);
  assert.equal(exportWindow({ kind: "month", year: 2026, month: 3 })(justAfterMidnight), true);
  assert.equal(exportWindow({ kind: "month", year: 2026, month: 2 })(justAfterMidnight), false);
  const newYear = new Date(2026, 0, 1, 0, 15);
  assert.equal(formatCsvDate(newYear), "2026-01-01");
  assert.equal(exportWindow({ kind: "year", year: 2026 })(newYear), true);
  assert.equal(formatCsvDate(new Date(2026, 11, 31, 23, 59)), "2026-12-31");
});

await group("formatters: plain two-decimal numbers", () => {
  assert.equal(formatCsvAmount(1200), "1200.00");
  assert.equal(formatCsvAmount(-1234567.5), "-1234567.50");
  assert.equal(formatCsvAmount(1.005), "1.01");
  assert.equal(formatCsvAmount(-0.001), "0.00");
  assert.equal(formatCsvAmount(0), "0.00");
  assert.equal(formatCsvAmount(26.33), "26.33");
});

await group("file name, period label and window for each period kind", () => {
  const month = { kind: "month", year: 2026, month: 2 };
  const year = { kind: "year", year: 2026 };
  const all = { kind: "all" };
  assert.equal(spreadsheetFileName(month), "recur-spreadsheet-2026-03.csv");
  assert.equal(spreadsheetFileName({ kind: "month", year: 2026, month: 11 }), "recur-spreadsheet-2026-12.csv");
  assert.equal(spreadsheetFileName(year), "recur-spreadsheet-2026.csv");
  assert.equal(spreadsheetFileName(all), "recur-spreadsheet-all-time.csv");
  assert.equal(exportPeriodLabel(month), "March 2026");
  assert.equal(exportPeriodLabel(year), "2026");
  assert.equal(exportPeriodLabel(all), "all time");
  const inMonth = exportWindow(month);
  assert.deepEqual([inMonth(new Date(2026, 2, 1)), inMonth(new Date(2026, 2, 31, 23, 59)), inMonth(new Date(2026, 3, 1)), inMonth(new Date(2025, 2, 15))], [true, true, false, false]);
  const inYear = exportWindow(year);
  assert.deepEqual([inYear(new Date(2026, 0, 1)), inYear(new Date(2026, 11, 31, 23, 59)), inYear(new Date(2025, 11, 31, 23, 59)), inYear(new Date(2027, 0, 1))], [true, true, false, false]);
  const inAll = exportWindow(all);
  assert.deepEqual([inAll(new Date(1999, 0, 1)), inAll(new Date(2099, 5, 5))], [true, true]);
});

await group("csvField: RFC 4180 quoting", () => {
  assert.equal(csvField("plain"), "plain");
  assert.equal(csvField("₱500 café ñ"), "₱500 café ñ");
  assert.equal(csvField("Café, Niño"), '"Café, Niño"');
  assert.equal(csvField('He said "hi"'), '"He said ""hi"""');
  assert.equal(csvField("a\nb"), '"a\nb"');
  assert.equal(csvField("a\r\nb"), '"a\r\nb"');
  assert.equal(csvField("a\rb"), '"a\rb"');
  assert.equal(csvField(""), "");
});

await group("neutralizeFormula: = + - @ and leading space, tab, CR", () => {
  for (const text of ["=SUM(A1)", "+1", "-2", "@x", " =1", "\t=1", "\r=1", "\n=1", "  +1"]) {
    assert.equal(neutralizeFormula(text), `'${text}`, JSON.stringify(text));
  }
  for (const text of ["Rent", "5 - 3", "a=b", "₱500", "", "x@y"]) {
    assert.equal(neutralizeFormula(text), text, JSON.stringify(text));
  }
});

await group("isSpreadsheetExportFile truth table", () => {
  const table = {
    "recur-spreadsheet-2026-03.csv": true,
    "recur-spreadsheet-2026.csv": true,
    "recur-spreadsheet-all-time.csv": true,
    "recur-spreadsheet-notes.txt": false,
    "recur-backup-2026-12-31.json": false,
    "other.csv": false,
    ImagePicker: false,
    "xrecur-spreadsheet-2026.csv": false,
    "Recur-Spreadsheet-2026.csv": false,
    "recur-spreadsheet-sub/x.csv": false,
    "": false,
  };
  for (const [name, expected] of Object.entries(table)) {
    assert.equal(isSpreadsheetExportFile(name), expected, JSON.stringify(name));
  }
});

await group("fixture: reversals and adjustments are settled before the mappers run", () => {
  assert.ok(ledger.some(({ kind }) => kind === "reversal"), "the raw ledger holds reversal rows");
  assert.ok(transactions.every(({ kind }) => kind !== "reversal"), "no reversal row is in effect");
  assert.ok(transactions.every(({ transferId }) => transferId !== "tr2"), "the reverted transfer and its fee are gone");
  assert.ok(transactions.some(({ kind }) => kind === "adjust"), "the adjustment stays in transactions");
  assert.equal(transactions.filter(({ kind }) => kind === "fee").length, 3, "three live fees");
  assert.equal(transactions.filter(({ transferId }) => transferId === "tr1").length, 4);
});

const allRows = rowsIn({ kind: "all" });

for (const { name, period, prefix } of WINDOWS) {
  await group(`rows ${name}: exactly the expected movements, oldest first`, () => {
    const rows = rowsIn(period);
    const expected = EXPECTED_ROWS.filter((line) => line.startsWith(prefix));
    assert.deepEqual(sorted(rows.map(signature)), sorted(expected));
    assert.ok(
      rows.every((r, index) => index === 0 || rows[index - 1].date.getTime() <= r.date.getTime()),
      "rows are ordered oldest first"
    );
  });
}

await group("rows: nothing for adjust, reversals, the reverted fee, the Existing loan or the ₱0 cycle", () => {
  const forbidden = [5000, 5, -5, 800, -800, 400, -400];
  for (const r of allRows) {
    assert.ok(!forbidden.includes(r.amount), `${signature(r)} comes from an adjust or a reversed row`);
    assert.notEqual(r.description, "Variable bill (Apr 2026)");
    assert.ok(!(r.type === "loanOut" && r.other === "Ben"), "the Existing loan has no Loan out row");
  }
  assert.equal(allRows.filter((r) => r.type === "fee").length, 3);
  assert.equal(allRows.filter((r) => r.description.startsWith("Variable bill")).length, 0);
  assert.equal(allRows.filter((r) => r.type === "loanOut").length, 2);
  assert.equal(allRows.length, EXPECTED_ROWS.length);
});

await group("rows: card charges and card bill payments carry distinct Types", () => {
  assert.notEqual(SPREADSHEET_ROW_TYPE_LABEL.cardCharge, SPREADSHEET_ROW_TYPE_LABEL.cardBillPayment);
  const labels = Object.values(SPREADSHEET_ROW_TYPE_LABEL);
  assert.equal(new Set(labels).size, labels.length, "every Type label is unique");
  const month = rowsIn(WINDOWS[0].period);
  assert.equal(month.filter((r) => r.type === "cardCharge").length, 2);
  assert.equal(month.filter((r) => r.type === "cardBillPayment").length, 1);
  assert.equal(total(month, "expense", "cardCharge", "fee"), -15931, "no bill payment inside Expense + Card charge + Fee");
});

await group("rows: overpayment income carries the category and the borrower, repayments sum to principal", () => {
  const month = rowsIn(WINDOWS[0].period);
  const overpayment = month.filter((r) => r.type === "income" && r.category === "Overpayment");
  assert.equal(overpayment.length, 1);
  assert.equal(overpayment[0].other, "Ana");
  assert.equal(overpayment[0].amount, 200);
  const repayments = loans.filter((entry) => entry.kind === "repayment");
  for (const entry of repayments) {
    const date = formatCsvDate(entry.effDate);
    const parts = allRows.filter((r) => r.type === "loanRepayment" && formatCsvDate(r.date) === date);
    assert.equal(norm(sum(parts.map((r) => r.amount))), entry.repayment.principal, `repayment ${entry.repayment.id}`);
  }
  assert.equal(month.filter((r) => r.type === "loanRepayment").length, 2, "one row per loan_in");
});

await group("fee row: the other account is the transfer's To account, not the earned-income account", () => {
  const ids = transactions.map(({ id }) => id);
  assert.ok(ids.indexOf(thirdIncome.id) < ids.indexOf(thirdIn.id), "the third account's income precedes the To leg");
  const fee = allRows.find((r) => r.type === "fee" && formatCsvDate(r.date) === "2026-04-27");
  assert.equal(fee.account, "BPI");
  assert.equal(fee.other, "GCash");
  const earned = allRows.find((r) => r.type === "income" && r.source === "transfer" && formatCsvDate(r.date) === "2026-04-27");
  assert.equal(earned.account, "Savings");
  assert.equal(earned.other, "BPI");
});

await group("exportPeriodOf: month from a local-midnight ISO, year, all", () => {
  assert.deepEqual(exportPeriodOf("month", dayjs("2026-04-01").startOf("month").toISOString(), 1999), { kind: "month", year: 2026, month: 3 });
  assert.equal(dayjs("2026-01-01").startOf("month").toISOString().slice(0, 10), "2025-12-31", "the check runs in Asia/Manila");
  assert.deepEqual(exportPeriodOf("month", dayjs("2026-01-01").startOf("month").toISOString(), 1999), { kind: "month", year: 2026, month: 0 });
  assert.deepEqual(exportPeriodOf("month", dayjs("2026-12-01").startOf("month").toISOString(), 1999), { kind: "month", year: 2026, month: 11 });
  assert.deepEqual(exportPeriodOf("year", dayjs("2026-04-01").toISOString(), 2025), { kind: "year", year: 2025 });
  assert.deepEqual(exportPeriodOf("all", dayjs("2026-04-01").toISOString(), 2025), { kind: "all" });
});

await group("rows: interest is gross plus a tax row, and the two add up to the entry's net", () => {
  const interestEntries = income.filter((entry) => entry.kind === "interest");
  for (const { name, period } of WINDOWS) {
    const rows = rowsIn(period);
    const inWindow = interestEntries.filter(({ effDate }) => exportWindow(period)(effDate));
    assert.equal(rows.filter((r) => r.type === "interest").length, inWindow.length, name);
    assert.equal(rows.filter((r) => r.type === "taxWithheld").length, inWindow.filter(({ tax }) => tax > 0).length, name);
    assert.equal(total(rows, "interest"), norm(sum(inWindow.map(({ interest }) => interest.amount))), name);
    assert.equal(total(rows, "taxWithheld"), norm(-sum(inWindow.map(({ tax }) => tax))), name);
    assert.equal(total(rows, "interest", "taxWithheld"), norm(sum(inWindow.map(({ amount }) => amount))), name);
  }
});

for (const { name, period } of WINDOWS) {
  const isIn = exportWindow(period);
  const rows = rowsIn(period);
  const summary = summarizePeriodActivity(feed, transactions, () => false, ({ effDate }) => isIn(effDate));
  const transferSum = norm(sum(summary.byFilter.transfers.map(({ amount }) => amount)));
  const statsExpenses = norm(sum(categoryRows(summary.byFilter.all, "expenses").map(({ amount }) => amount)));
  const contract = [
    ["paidTotal = -(Expense + Card bill payment + Fee)", summary.paidTotal, -total(rows, "expense", "cardBillPayment", "fee")],
    ["chargedTotal = -Card charge", summary.chargedTotal, -total(rows, "cardCharge")],
    ["fees = -Fee", summary.fees, -total(rows, "fee")],
    ["moneyIn = Income + Interest + Tax withheld", summary.moneyIn, total(rows, "income", "interest", "taxWithheld")],
    [
      "transferIncome = Income rows from transfers",
      summary.transferIncome,
      norm(sum(rows.filter((r) => r.type === "income" && r.source === "transfer").map((r) => r.amount))),
    ],
    ["lent = -Loan out", summary.lent, -total(rows, "loanOut")],
    ["repaid = Loan repayment", summary.repaid, total(rows, "loanRepayment")],
    ["Transfers hero = -Transfer", transferSum, -total(rows, "transfer")],
    [
      "All hero = every row but Card charge, Transfer, Loan out, Loan repayment",
      summary.moneyIn - summary.paidTotal,
      total(rows, "expense", "cardBillPayment", "fee", "income", "interest", "taxWithheld"),
    ],
    ["Stats Expenses = -(Expense + Card charge + Fee)", statsExpenses, -total(rows, "expense", "cardCharge", "fee")],
  ];
  for (const [label, actual, expected] of contract) {
    await group(`reconcile ${name}: ${label}`, () => {
      assert.equal(norm(actual), norm(expected));
    });
  }
}

await group("reconcile month: hand-computed figures", () => {
  const { period } = WINDOWS[0];
  const isIn = exportWindow(period);
  const summary = summarizePeriodActivity(feed, transactions, () => false, ({ effDate }) => isIn(effDate));
  assert.equal(norm(summary.paidTotal), 16431);
  assert.equal(norm(summary.chargedTotal), 3500);
  assert.equal(norm(summary.fees), 31);
  assert.equal(norm(summary.moneyIn), 30306.33);
  assert.equal(norm(summary.transferIncome), 80);
  assert.equal(norm(summary.lent), 5000);
  assert.equal(norm(summary.repaid), 2500);
  assert.equal(norm(summary.moneyIn - summary.paidTotal), 13875.33);
});

const TEXT_CASES = [
  ["Café, Niño", "Café, Niño"],
  ['He said "hi"', 'He said "hi"'],
  ["line1\nline2", "line1\nline2"],
  ["a\r\nb", "a\r\nb"],
  ["=SUM(A1)", "'=SUM(A1)"],
  ["+1", "'+1"],
  ["-2", "'-2"],
  ["@x", "'@x"],
  [" =1", "' =1"],
  ["\t=1", "'\t=1"],
  ["\r=1", "'\r=1"],
  ["₱500 bonus", "₱500 bonus"],
  ["plain", "plain"],
];
const textFeed = {
  paid: [
    {
      kind: "expense",
      key: "dinner",
      expense: expense("dinner", "Food", "one-off", "Dinner", "bpi"),
      refDate: at(2026, 3, 9),
      effDate: at(2026, 3, 9),
      amount: 500,
      isCard: false,
      paidTxn: undefined,
    },
  ],
  charged: [],
  income: TEXT_CASES.map(([text], index) => ({
    kind: "income",
    key: `text${index}`,
    income: {
      id: `text${index}`,
      accountId: "bpi",
      amount: 10 + index,
      kind: "income",
      note: null,
      category: text,
      createdAt: at(2026, 3, 9).toISOString(),
    },
    loan: undefined,
    effDate: at(2026, 3, 9),
    amount: 10 + index,
  })),
  transfers: [],
  loans: [],
};
const textRows = buildSpreadsheetRows({ feed: textFeed, transactions: [], nameOf, isIn: () => true });
const textCsv = spreadsheetCsv(textRows);

await group("csv: BOM, header, CRLF endings, ₱ and accents", () => {
  const csv = spreadsheetCsv(allRows);
  assert.ok(csv.startsWith("\uFEFF"));
  assert.equal(csv.slice(1, csv.indexOf("\r\n")), "Date,Type,Description,Category,Account,Signed amount (₱),Borrower or other account");
  assert.deepEqual([...SPREADSHEET_COLUMNS], ["Date", "Type", "Description", "Category", "Account", "Signed amount (₱)", "Borrower or other account"]);
  assert.ok(csv.endsWith("\r\n"));
  assert.equal(csv.split("\r\n").length - 1, allRows.length + 1, "one CRLF per row plus the header");
  assert.ok(textCsv.includes('"Café, Niño"'), "quoted, accents intact");
  assert.ok(textCsv.includes('"He said ""hi"""'));
  assert.ok(textCsv.includes('"line1\nline2"') && textCsv.includes('"a\r\nb"'), "line breaks are quoted");
  assert.ok(textCsv.includes("₱500 bonus"), "₱ survives");
  assert.equal(spreadsheetCsv([]), "\uFEFFDate,Type,Description,Category,Account,Signed amount (₱),Borrower or other account\r\n");
});

await group("csv: no bare LF or CR outside quotes", () => {
  for (const csv of [textCsv, spreadsheetCsv(allRows)]) {
    const unquoted = csv.replace(/"(?:[^"]|"")*"/g, "");
    assert.doesNotMatch(unquoted, /(?<!\r)\n/, "a bare LF");
    assert.doesNotMatch(unquoted, /\r(?!\n)/, "a bare CR");
  }
});

await group("csv: formula injection on text cells, produced by the real rows", () => {
  const parsed = parseCsv(textCsv).slice(1);
  const incomeRecords = parsed.filter((record) => record[1] === "Income");
  assert.equal(incomeRecords.length, TEXT_CASES.length);
  for (const [index, [, expected]] of TEXT_CASES.entries()) {
    const record = incomeRecords[index];
    assert.equal(record[2], expected, `description ${JSON.stringify(expected)}`);
    assert.equal(record[3], expected, `category ${JSON.stringify(expected)}`);
  }
});

await group("csv: a negative amount stays a plain number", () => {
  const parsed = parseCsv(textCsv).slice(1);
  const dinner = parsed.find((record) => record[2] === "Dinner");
  assert.equal(dinner[5], "-500.00");
  assert.ok(textCsv.includes(",-500.00,"), "unquoted, no apostrophe");
  assert.ok(!textCsv.includes("'-500.00") && !textCsv.includes('"-500.00"'));
});

await group("csv: round trip through an RFC 4180 parser, producer output", () => {
  for (const [rows, csv] of [
    [allRows, spreadsheetCsv(allRows)],
    [textRows, textCsv],
  ]) {
    const records = parseCsv(csv);
    assert.deepEqual(records[0], [...SPREADSHEET_COLUMNS]);
    const body = records.slice(1);
    assert.equal(body.length, rows.length);
    assert.ok(body.every((record) => record.length === SPREADSHEET_COLUMNS.length), "7 columns on every line");
    for (const type of Object.keys(SPREADSHEET_ROW_TYPE_LABEL)) {
      const label = SPREADSHEET_ROW_TYPE_LABEL[type];
      const fromCsv = norm(sum(body.filter((record) => record[1] === label).map((record) => Number(record[5]))));
      assert.equal(fromCsv, total(rows, type), `sum of ${label}`);
    }
  }
  const body = parseCsv(spreadsheetCsv(allRows)).slice(1);
  body.forEach((record, index) => {
    const source = allRows[index];
    assert.deepEqual(record, [
      formatCsvDate(source.date),
      SPREADSHEET_ROW_TYPE_LABEL[source.type],
      source.description,
      source.category,
      source.account,
      source.amount.toFixed(2),
      source.other,
    ]);
  });
});

await group("csv: amounts are plain numbers", () => {
  for (const record of parseCsv(spreadsheetCsv(allRows)).slice(1)) {
    assert.match(record[5], /^-?\d+\.\d{2}$/, record[5]);
  }
  assert.doesNotMatch(spreadsheetCsv(allRows), /"-?\d+\.\d{2}"/, "no amount cell is quoted");
});

await group("dates: a just-after-midnight Manila entry keeps its local day in the file", () => {
  const records = parseCsv(spreadsheetCsv(allRows)).slice(1);
  const salary = records.find((record) => record[2] === "April salary, net");
  const gift = records.find((record) => record[2] === "New year gift");
  assert.equal(salary[0], "2026-04-01");
  assert.equal(gift[0], "2026-01-01");
  assert.ok(rowsIn({ kind: "month", year: 2026, month: 3 }).some((r) => r.description === "April salary, net"));
  assert.ok(!rowsIn({ kind: "month", year: 2026, month: 2 }).some((r) => r.description === "April salary, net"));
  assert.ok(rowsIn({ kind: "year", year: 2026 }).some((r) => r.description === "New year gift"));
  assert.ok(!rowsIn({ kind: "year", year: 2025 }).some((r) => r.description === "New year gift"));
});

await group("empty period: plan is empty with no rows, or with only a ₱0 cycle", () => {
  const none = { kind: "month", year: 2027, month: 0 };
  assert.deepEqual(planSpreadsheetExport(rowsIn(none), none), { kind: "empty" });
  const zeroOnly = buildSpreadsheetRows({
    feed: { paid: [zeroCycle], charged: [], income: [], transfers: [], loans: [] },
    transactions: [],
    nameOf,
    isIn: () => true,
  });
  assert.deepEqual(zeroOnly, []);
  assert.deepEqual(planSpreadsheetExport(zeroOnly, { kind: "all" }), { kind: "empty" });
});

await group("plan: a non-empty window gives count, file name and the CSV", () => {
  const month = { kind: "month", year: 2026, month: 3 };
  const rows = rowsIn(month);
  const plan = planSpreadsheetExport(rows, month);
  assert.equal(plan.kind, "file");
  assert.equal(plan.count, rows.length);
  assert.equal(plan.count, 22);
  assert.equal(plan.fileName, "recur-spreadsheet-2026-04.csv");
  assert.equal(plan.csv, spreadsheetCsv(rows));
  const year = planSpreadsheetExport(rowsIn({ kind: "year", year: 2026 }), { kind: "year", year: 2026 });
  assert.equal(year.fileName, "recur-spreadsheet-2026.csv");
  assert.equal(year.count, 29);
  const all = planSpreadsheetExport(allRows, { kind: "all" });
  assert.equal(all.fileName, "recur-spreadsheet-all-time.csv");
  assert.equal(all.count, 30);
});

await group("cache cleanup: only recur-spreadsheet-*.csv files go", async () => {
  const directory = "file:///cache/";
  const files = new Map(
    [
      "recur-spreadsheet-2026-02.csv",
      "recur-spreadsheet-all-time.csv",
      "recur-spreadsheet-2026-03.csv",
      "recur-backup-2026-12-31.json",
      "recur-spreadsheet-notes.txt",
      "other.csv",
      "ImagePicker",
    ].map((name) => [name, `old ${name}`])
  );
  const removed = [];
  const fs = {
    directory,
    list: async (listed) => {
      assert.equal(listed, directory);
      return [...files.keys()];
    },
    remove: async (uri) => {
      assert.ok(uri.startsWith(directory), "remove takes a full URI");
      const name = uri.slice(directory.length);
      assert.ok(files.delete(name), `${name} existed`);
      removed.push(name);
    },
    write: async (uri, contents) => {
      files.set(uri.slice(directory.length), contents);
    },
  };
  const csv = spreadsheetCsv(rowsIn({ kind: "month", year: 2026, month: 2 }));
  const uri = await writeSpreadsheetFile(fs, "recur-spreadsheet-2026-03.csv", csv);
  assert.equal(uri, `${directory}recur-spreadsheet-2026-03.csv`);
  assert.deepEqual(sorted(removed), ["recur-spreadsheet-2026-02.csv", "recur-spreadsheet-2026-03.csv", "recur-spreadsheet-all-time.csv"]);
  assert.deepEqual(sorted([...files.keys()]), [
    "ImagePicker",
    "other.csv",
    "recur-backup-2026-12-31.json",
    "recur-spreadsheet-2026-03.csv",
    "recur-spreadsheet-notes.txt",
  ]);
  assert.equal(files.get("recur-spreadsheet-2026-03.csv"), csv);
  assert.ok(files.get("recur-spreadsheet-2026-03.csv").startsWith("\uFEFF"), "the BOM is written");
  assert.equal(files.get("recur-backup-2026-12-31.json"), "old recur-backup-2026-12-31.json");
  assert.equal(files.get("other.csv"), "old other.csv");
});

if (failures > 0) {
  console.error(`spreadsheet-export-check: ${failures} group(s) failed`);
  process.exit(1);
}
console.log("spreadsheet-export-check: ok");
