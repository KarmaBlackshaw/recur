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
const { accrueInterest, netInterestPerPeriod, periodEnds } = await import("../utils/interest.ts");
const { netInterest } = await import("../utils/accounts/netInterest.ts");
const { round } = await import("../utils/round.ts");

const round2 = (n) => round(n, 2);

// Raw subtraction drifts off the centavo; netInterest does not.
assert.notEqual(32.92 - 6.59, 26.33);
assert.equal(netInterest(32.92, 6.59), 26.33);
assert.notEqual(1.07 - 0.21, 0.86);
assert.equal(netInterest(1.07, 0.21), 0.86);
assert.equal(netInterest(32.92, 0), 32.92);
assert.equal(netInterest(0, 0), 0);
assert.equal(round(1.005, 2), 1.01);
assert.notEqual(Math.round(1.005 * 100) / 100, 1.01);

assert.equal(netInterestPerPeriod(10000, 4, 20, "monthly"), round((((10000 * 4) / 100 / 12) * (1 - 20 / 100)), 2));
assert.equal(netInterestPerPeriod(10000, 4, 20, "monthly"), 26.67);
assert.equal(netInterestPerPeriod(10000, 4, 20, "daily"), 0.88);
assert.equal(netInterestPerPeriod(-500, 4, 20, "daily"), 0);

const daily = accrueInterest({
  rate: 4,
  period: "daily",
  taxRate: 20,
  from: "2026-01-01",
  today: "2026-02-01",
  balanceAt: () => 10000,
});
assert.equal(periodEnds("2026-01-01", "2026-02-01", "daily").length, 30);
assert.equal(daily.gross, 32.92);
assert.equal(netInterest(daily.gross, daily.tax), 26.33);
assert.equal(daily.through, "2026-01-31");

assert.equal(
  accrueInterest({ rate: 4, period: "daily", taxRate: 20, from: "2026-01-31", today: "2026-02-01", balanceAt: () => 10000 }),
  null,
);

const negative = accrueInterest({
  rate: 4,
  period: "daily",
  taxRate: 20,
  from: "2026-01-01",
  today: "2026-02-01",
  balanceAt: () => -500,
});
assert.equal(negative.gross, 0);

assert.deepEqual(periodEnds("2026-01-15", "2026-04-02", "monthly"), ["2026-01-31", "2026-02-28", "2026-03-31"]);

const prorated = accrueInterest({ rate: 12, period: "monthly", taxRate: 0, from: "2026-01-15", today: "2026-02-02", balanceAt: () => 10000 });
assert.equal(prorated.gross, round2((10000 * 0.12 * 16) / 365));
assert.equal(prorated.gross, 52.6);

const fullMonth = accrueInterest({ rate: 12, period: "monthly", taxRate: 0, from: "2025-12-31", today: "2026-02-01", balanceAt: () => 10000 });
assert.equal(fullMonth.gross, 100);
