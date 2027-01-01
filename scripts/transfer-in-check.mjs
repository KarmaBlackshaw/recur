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
const { toCents } = await import("../utils/accounts/toCents.ts");
const { transferInSource } = await import("../utils/accounts/transferInSource.ts");
const { transferInFromId } = await import("../utils/accounts/transferInFromId.ts");
const { shortfallSource } = await import("../utils/accounts/shortfallSource.ts");
const { sourceBalances } = await import("../utils/accounts/sourceBalances.ts");

assert.equal(toCents(150.3), 15030);
assert.equal(toCents(100.1 + 0.2), 10030);
assert.equal(toCents(0.01), 1);
assert.equal(toCents(-2.5), -250);

const src = (id, balance) => ({ id, balance });
const base = { overdraftAccountId: "gcash", shortfall: 2000, fromId: "gcash", toId: "visa", isTransferIn: false };
const pick = (overrides) => transferInSource({ ...base, sources: [src("gcash", 3000), src("bpi", 3000)], ...overrides });

assert.equal(pick({}), "bpi", "pay a Visa bill from a funded second account");
assert.equal(pick({ sources: [src("gcash", 3000), src("bpi", 1999.99)] }), undefined, "one cent short");
assert.equal(pick({ sources: [src("gcash", 3000), src("bpi", 2000)] }), "bpi", "exact cover");
assert.equal(
  pick({ toId: "maya", sources: [src("gcash", 3000), src("bpi", 3000), src("maya", 10000)] }),
  "bpi",
  "the To account is never the source",
);
assert.equal(pick({ toId: "bpi", sources: [src("gcash", 3000), src("bpi", 3000)] }), undefined, "two accounts only");
assert.equal(pick({ isTransferIn: true }), undefined, "never offered on a Transfer in");
assert.equal(
  pick({ fromId: "bpi", toId: "gcash", sources: [src("gcash", 3000), src("bpi", 3000), src("maya", 5000)] }),
  "maya",
  "edit transfer with overdraft on To",
);
assert.equal(
  pick({ fromId: "bpi", toId: "gcash", sources: [src("gcash", 3000), src("bpi", 9000)] }),
  undefined,
  "the From account is excluded even when richest",
);
assert.equal(pick({ sources: [src("gcash", 3000), src("a", 2500), src("b", 2500)] }), "a", "a tie keeps the first");
assert.equal(pick({ sources: [] }), undefined, "no sources");
assert.equal(pick({ sources: [src("gcash", 3000), src("bpi", -5)] }), undefined, "negative balance");
assert.equal(pick({ shortfall: 150.1 + 0.2, sources: [src("gcash", 3000), src("bpi", 150.3)] }), "bpi", "cents compare");

const fromSources = [src("bpi", 3000), src("gcash", 3000), src("maya", 10000), src("cash", 50)];
const from = (fromAccountId, sources = fromSources) => transferInFromId({ toAccountId: "gcash", fromAccountId, sources });

assert.equal(from("bpi"), "bpi");
assert.equal(from("gcash"), "", "From equal to To");
assert.equal(from("gone"), "", "From not in sources");
assert.equal(from(undefined), "maya");
assert.equal(from(""), "maya");
assert.equal(from(undefined, [src("gcash", 3000)]), "");
assert.equal(from(undefined, [src("gcash", 3000), src("a", 100), src("b", 100)]), "a", "a tie keeps the first");
assert.equal(from(undefined, []), "");

// shortfallSource: overdraft account "checking", sources are the other accounts.
const pickShort = (shortfall, sources, excludeIds) =>
  shortfallSource({ overdraftAccountId: "checking", shortfall, sources, ...(excludeIds ? { excludeIds } : {}) });

assert.equal(pickShort(150, [src("savings", 300), src("wallet", 300)]), "savings", "a tie keeps the first");
assert.equal(pickShort(150, [src("wallet", 300), src("savings", 300)]), "wallet", "a tie keeps the first, swapped");
assert.equal(pickShort(150, [src("savings", 149.99)]), undefined, "one cent short");
assert.equal(pickShort(150, [src("savings", 150.0)]), "savings", "exact cover");
assert.equal(pickShort(150, [src("savings", 150.01)]), "savings", "one cent over");
assert.equal(pickShort(150, [src("checking", 9000), src("savings", 200)]), "savings", "the overdraft account is never picked");
assert.equal(pickShort(150, [src("checking", 9000)]), undefined, "only the overdraft account");
assert.equal(pickShort(150, [src("savings", 300)], ["savings"]), undefined, "excluded id");
assert.equal(pickShort(150, [src("x", 9000), src("savings", 300)], [undefined, "x"]), "savings", "undefined id excludes nothing");
assert.equal(pickShort(150, [src("savings", 300)], [undefined, "x"]), "savings", "unmatched exclude id");
assert.equal(pickShort(150, [src("savings", 300)], [""]), "savings", "empty id is harmless");
assert.equal(pickShort(0.01, [src("savings", 0), src("wallet", -5)]), undefined, "0 and -5 never cover 0.01");
assert.equal(pickShort(150, []), undefined, "no sources");
assert.equal(pickShort(150.3, [src("savings", 150.1 + 0.2)]), "savings", "cents compare: 150.1 + 0.2 covers 150.3");
assert.equal(
  pickShort(150, [src("checking", 9000), src("wallet", 200), src("savings", 300)]),
  transferInSource({ ...base, overdraftAccountId: "checking", shortfall: 150, fromId: "", toId: "", sources: [src("checking", 9000), src("wallet", 200), src("savings", 300)] }),
  "no excludeIds equals transferInSource with isTransferIn false",
);

// sourceBalances: an unrelated credit leg comes first.
const accounts = [
  { id: "visa", type: "credit" },
  { id: "checking", type: "debit" },
  { id: "wallet", type: "cash" },
  { id: "amex", type: "credit" },
  { id: "savings", type: "debit" },
];
const balances = { visa: -500, checking: 1200.5, wallet: 0, amex: -10, savings: 75 };
assert.deepEqual(
  sourceBalances(accounts, (id) => balances[id]),
  [src("checking", 1200.5), src("wallet", 0), src("savings", 75)],
  "credit dropped, order kept, 0 balance kept",
);
assert.deepEqual(sourceBalances([], () => 1), [], "no accounts");

// Landing equals label: a seeded sweep against a brute-force oracle.
let seed = 20240607;
const rand = (n) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return Math.floor((seed / 2 ** 32) * n);
};
const balanceGrid = [-500, 0, 1, 14999, 15000, 15001, 30000];
const shortfallGrid = [1, 14999, 15000, 15001, 30000];
let covered = 0;
for (let i = 0; i < 20000; i++) {
  const count = 1 + rand(6);
  const ids = Array.from({ length: count }, (_, k) => `s${k}`);
  const sources = ids.map((id) => src(id, balanceGrid[rand(balanceGrid.length)] / 100));
  const overdraftAccountId = rand(4) === 0 ? "absent" : ids[rand(count)];
  const shortfallCents = shortfallGrid[rand(shortfallGrid.length)];
  const shortfall = shortfallCents / 100;
  const fromId = rand(2) === 0 ? undefined : ids[rand(count)];
  const toId = rand(2) === 0 ? undefined : ids[rand(count)];
  const excludeIds = [fromId, toId];

  let expected;
  let bestCents = -Infinity;
  for (const source of sources) {
    const cents = Math.round(source.balance * 100);
    if (source.id === overdraftAccountId || source.id === fromId || source.id === toId) {
      continue;
    }
    if (cents > bestCents) {
      bestCents = cents;
      expected = source.id;
    }
  }
  if (bestCents < shortfallCents) {
    expected = undefined;
  }

  const got = shortfallSource({ overdraftAccountId, shortfall, sources, excludeIds });
  assert.equal(got, expected, `world ${i}: shortfallSource equals the oracle`);
  if (got !== undefined) {
    covered++;
    assert.notEqual(got, overdraftAccountId, `world ${i}: never the overdraft account`);
    assert.ok(!excludeIds.includes(got), `world ${i}: never an excluded id`);
    assert.equal(transferInFromId({ toAccountId: overdraftAccountId, fromAccountId: got, sources }), got, `world ${i}: landing keeps the label's source`);
  }

  const input = { overdraftAccountId, shortfall, fromId: fromId ?? "", toId: toId ?? "", sources };
  assert.equal(transferInSource({ ...input, isTransferIn: true }), undefined, `world ${i}: never on a Transfer in`);
  assert.equal(transferInSource({ ...input, isTransferIn: false }), got, `world ${i}: transferInSource equals shortfallSource`);
}
assert.ok(covered > 2000 && covered < 18000, `the sweep covers both outcomes (covered ${covered})`);

console.log("transfer-in-check passed");
