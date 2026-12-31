import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../", import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      return nextResolve(new URL(`${specifier.slice(2)}.ts`, root).href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { computeDueBills } = await import("../utils/computeDueBills.ts");
const { monthKey } = await import("../utils/monthKey.ts");
const { equal } = assert;

const expense = {
  id: "e1",
  name: "Rent",
  category: "housing",
  amount: 100,
  dueDay: 15,
  recurrence: "monthly",
  status: "unpaid",
  isVariable: false,
  createdAt: "2020-01-01T00:00:00.000Z",
  startYear: 2020,
  startMonth: 0,
};
const cardBill = {
  account: { id: "card1" },
  year: 2020,
  month: 2,
  dueDate: new Date(2020, 2, 15),
  estimate: 100,
  amount: 100,
  isEstimate: false,
  paid: 0,
  remaining: 100,
  isPaid: false,
};

const dueBillsOn = (today, cardBills = []) =>
  computeDueBills({
    expenses: [expense],
    getMonthStatus: () => "unpaid",
    getBillProgress: () => ({ bill: 100, paid: 0, left: 100 }),
    getCardBills: (year, month) => cardBills.filter((b) => b.year === year && b.month === month),
    today,
  });
const keys = (entries) => entries.map((entry) => entry.key);
const cycle = (month) => monthKey("e1", 2020, month);
const cardKey = "bill-card1-2020-2";

const early = dueBillsOn(new Date(2020, 2, 10));
equal(keys(early.overdue).includes(cycle(0)), true, "Jan 2020 overdue");
equal(keys(early.overdue).includes(cycle(1)), true, "Feb 2020 overdue");
equal(keys(early.overdue).includes(cycle(2)), false, "Mar 2020 not overdue before its due day");
equal(keys(early.upcoming).includes(cycle(2)), true, "Mar 2020 upcoming");
equal(keys(early.upcoming).includes(cycle(3)), true, "Apr 2020 upcoming");

const dueToday = dueBillsOn(new Date(2020, 2, 15, 14, 30));
equal(keys(dueToday.upcoming).includes(cycle(2)), true, "a bill due today is upcoming at any time of day");
equal(keys(dueToday.overdue).includes(cycle(2)), false, "a bill due today is not overdue");
equal(keys(dueToday.overdue).includes(cycle(1)), true, "yesterday's cycle stays overdue");

const cardDueToday = dueBillsOn(new Date(2020, 2, 15, 14, 30), [cardBill]);
equal(keys(cardDueToday.upcoming).includes(cardKey), true, "a card bill due today is upcoming");
equal(keys(cardDueToday.overdue).includes(cardKey), false, "a card bill due today is not overdue");

const cardDayAfter = dueBillsOn(new Date(2020, 2, 16, 0, 5), [cardBill]);
equal(keys(cardDayAfter.overdue).includes(cardKey), true, "a card bill due yesterday is overdue");

console.log("due-bills-check ok");
