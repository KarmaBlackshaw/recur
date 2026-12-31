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
const { shortfallTitle, shortfallBalanceLine, shortfallWayOut, transferInLabel, transferInReceiptText } = await import(
  "../utils/accounts/shortfallCopy.ts"
);

// Title: the amount is its own part so the callout can colour it.
assert.deepEqual(shortfallTitle("Checking", 150), { lead: "Checking is ", amount: "₱150.00", tail: " short" });
assert.deepEqual(shortfallTitle("E-wallet", 1234.5), { lead: "E-wallet is ", amount: "₱1,234.50", tail: " short" });

// Balance line: [available, shortfall, current, expected].
const line = (available, shortfall, current) => shortfallBalanceLine({ name: "Checking", available, shortfall, current });
const lineRows = [
  [150, 150, 50, "Checking has ₱150.00 of ₱300.00."],
  [50, 250, 50, "Checking has ₱50.00 of ₱300.00."],
  [0.1, 0.2, 0.1, "Checking has ₱0.10 of ₱0.30."],
  [1000.5, 0.01, 1000.5, "Checking has ₱1,000.50 of ₱1,000.51."],
  [-300, 200, 200, "Checking has ₱200.00."],
  [0, 300, 0, "Checking is at ₱0.00."],
  [-50, 150, -50, "Checking is already ₱50.00 below zero."],
  [0.004, 100, 0, "Checking is at ₱0.00."],
  [-0.004, 100, 0, "Checking is at ₱0.00."],
  // Off the cent grid: needed is a cents sum (1 + 1 = 2), not a float sum that formats to 0.01.
  [0.005, 0.005, 0, "Checking has ₱0.01 of ₱0.02."],
];
for (const [available, shortfall, current, expected] of lineRows) {
  assert.equal(line(available, shortfall, current), expected, `balance line {${available}, ${shortfall}, ${current}}`);
}

// Way out, every surface.
const wayOut = (surface, available, shortfall, current) =>
  shortfallWayOut({ surface, name: "Checking", available, shortfall, current });
assert.equal(wayOut("transfer", 50, 250, 50), "Lower the amount or pick a From account with enough.");
assert.equal(wayOut("spend", 50, 250, 50), "Lower the amount or pick an account with enough.");
assert.equal(wayOut("receive", 50, 250, 50), "Raise the amount or keep it in Checking.");
assert.equal(
  wayOut("confirm", 50, 250, 50),
  "Checking has ₱50.00 of ₱300.00. No other account has enough to cover it.",
);
assert.equal(wayOut("confirm", 0, 300, 0), "Checking is at ₱0.00. No other account has enough to cover it.");
assert.equal(
  wayOut("confirm", -50, 150, -50),
  "Checking is already ₱50.00 below zero. No other account has enough to cover it.",
);

// Action label.
assert.equal(transferInLabel(150, "Savings"), "Transfer ₱150.00 from Savings");
assert.equal(transferInLabel(1234.5, "E-wallet"), "Transfer ₱1,234.50 from E-wallet");

// Receipt.
const receipt = (amount, toBalance) => transferInReceiptText({ amount, fromName: "Savings", toName: "Checking", toBalance });
assert.equal(receipt(500, 1000), "₱500.00 moved in from Savings. Checking has ₱1,000.00.");
assert.equal(receipt(0.3, 0), "₱0.30 moved in from Savings. Checking has ₱0.00.");
assert.equal(receipt(500, -20), "₱500.00 moved in from Savings.");
assert.equal(receipt(500, -0.004), "₱500.00 moved in from Savings. Checking has ₱0.00.");

// Sweep: available in cents (step 1 near zero, step 50 elsewhere, plus +-1 and +-0.4 cent).
const availableCents = new Set([1, -1, 0.4, -0.4]);
for (let cents = -20000; cents <= 20000; cents += Math.abs(cents) <= 100 ? 1 : 50) {
  availableCents.add(cents);
}
const shortfallCents = [1, 50, 15000, 99999];
const currents = [-50, 0, 200];
const surfaces = ["transfer", "spend", "receive", "confirm"];
const names = ["Checking", "E-wallet"];
const forbidden = ["—", "–", "NaN", "undefined", "₱-", "-₱"];
const toCents = (text) => Math.round(parseFloat(text.replace(/,/g, "")) * 100);
let swept = 0;
for (const aCents of availableCents) {
  for (const sCents of shortfallCents) {
    for (const current of currents) {
      for (const name of names) {
        const available = aCents / 100;
        const shortfall = sCents / 100;
        // Only the balance line and the confirm way-out carry the has/of pair.
        const outputs = [
          [shortfallBalanceLine({ name, available, shortfall, current }), true],
          ...surfaces.map((surface) => [
            shortfallWayOut({ surface, name, available, shortfall, current }),
            surface === "confirm",
          ]),
        ];
        for (const [out, hasBalance] of outputs) {
          const ctx = `${JSON.stringify({ name, aCents, sCents, current })} -> ${out}`;
          for (const bad of forbidden) {
            assert.ok(!out.includes(bad), `"${bad}" in ${ctx}`);
          }
          if (hasBalance && Math.round(aCents) > 0) {
            const match = out.match(/has ₱([\d,]+\.\d{2}) of ₱([\d,]+\.\d{2})\./);
            assert.ok(match, `has/of pair missing in ${ctx}`);
            const [has, of] = [toCents(match[1]), toCents(match[2])];
            assert.equal(of - has, sCents, `of - has must equal the shortfall in ${ctx}`);
            assert.ok(has > 0, `has must be positive in ${ctx}`);
          } else {
            assert.ok(!out.includes(" of ₱"), `no "of" pair for a zero or negative balance in ${ctx}`);
          }
          swept += 1;
        }
      }
    }
  }
}
assert.ok(swept > 0, "the sweep ran");

// Sweep the label and receipt for the same forbidden text.
for (const cents of availableCents) {
  const outputs = [
    transferInLabel(Math.abs(cents) / 100 + 0.01, "Savings"),
    receipt(Math.abs(cents) / 100 + 0.01, cents / 100),
  ];
  for (const out of outputs) {
    for (const bad of forbidden) {
      assert.ok(!out.includes(bad), `"${bad}" in ${out}`);
    }
  }
}

console.log("shortfall-callout-check: all checks passed");
