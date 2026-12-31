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
const { netWorthTicks } = await import("../utils/netWorth/netWorthTicks.ts");
const { pointOverline, pointTitle, netWorthChange, historyEmptyMessage } = await import("../utils/netWorth/netWorthLabels.ts");
const { netWorthRows } = await import("../utils/netWorth/netWorthRows.ts");
const { netWorthParts } = await import("../utils/netWorth/netWorthParts.ts");
const { roundMoney } = await import("../utils/netWorth/roundMoney.ts");
const { parseAmountsHidden, NET_WORTH_RANGES, DEFAULT_NET_WORTH_RANGE } = await import("../constants/netWorth.ts");
const { layoutLine, placeEndLabel, placeTick } = await import("../utils/charts/layoutLine.ts");

const monthKeys = (startKey, count) => {
  const [startYear, startMonth] = startKey.split("-").map(Number);
  return Array.from({ length: count }, (_, i) => {
    const index = startMonth - 1 + i;
    const year = startYear + Math.floor(index / 12);
    return `${year}-${String((index % 12) + 1).padStart(2, "0")}`;
  });
};

const point = (key, net, isToday = false) => {
  const [year, month] = key.split("-").map(Number);
  return { key, date: new Date(year, month - 1, 1), isToday, net, assets: net, lent: 0, owed: 0 };
};

const windowOf = (startKey, nets) => {
  const keys = monthKeys(startKey, nets.length);
  return keys.map((key, i) => point(key, nets[i], i === nets.length - 1));
};

const ticksOf = (startKey, count, range) => netWorthTicks(monthKeys(startKey, count).map((key) => ({ key })), range);

const check = (id, run) => {
  run();
  console.log(`ok ${id}`);
};

check("C1 netWorthTicks", () => {
  assert.deepEqual(ticksOf("2026-07", 6, "6m"), ["J", "A", "S", "O", "N", "D"], "6m: every initial");

  const all22 = ticksOf("2025-03", 22, "all");
  const keys22 = monthKeys("2025-03", 22);
  keys22.forEach((key, i) => {
    const month = key.slice(5);
    if (key === "2026-01") {
      assert.equal(all22[i], "2026", "a year on Jan 2026");
    } else if (month === "04") {
      assert.equal(all22[i], "A", `${key} is an April tick`);
    } else if (month === "07") {
      assert.equal(all22[i], "J", `${key} is a July tick`);
    } else if (month === "10") {
      assert.equal(all22[i], "O", `${key} is an October tick`);
    } else {
      assert.equal(all22[i], undefined, `${key} has no tick`);
    }
  });
  assert.equal(all22[0], undefined, "Mar 2025 has no tick");

  assert.deepEqual(ticksOf("2026-08", 5, "all"), ["A", "S", "O", "N", "D"], "All, 5 points: every initial");
  assert.deepEqual(ticksOf("2026-01", 12, "12m"), ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"], "12m: every initial");

  const keys121 = monthKeys("2000-03", 121);
  ticksOf("2000-03", 121, "all").forEach((tick, i) => {
    const key = keys121[i];
    assert.equal(tick, key.endsWith("-01") ? key.slice(0, 4) : undefined, `All, 121 points: ${key}`);
  });

  const keys241 = monthKeys("2000-03", 241);
  ticksOf("2000-03", 241, "all").forEach((tick, i) => {
    const key = keys241[i];
    const year = Number(key.slice(0, 4));
    const isTickYear = key.endsWith("-01") && (year - 2001) % 2 === 0;
    assert.equal(tick, isTickYear ? key.slice(0, 4) : undefined, `All, 241 points: ${key}`);
  });

  ["6m", "12m"].forEach((range) => {
    const ticks = ticksOf("2026-09", 12, range);
    assert.ok(ticks.every((tick) => tick?.length === 1), `${range} never produces a year`);
  });
});

check("C2 pointOverline / pointTitle", () => {
  assert.equal(pointOverline({ key: "2026-12", isToday: true }), "Net worth today");
  assert.equal(pointOverline({ key: "2026-08", isToday: false }), "Net worth · end of Aug 2026");
  assert.equal(pointTitle({ key: "2026-08" }), "August 2026");
});

check("C3 netWorthChange", () => {
  const sixMonths = windowOf("2026-07", [206000.0, 219500.25, 227000.0, 236800.4, 241250.0, 248376.12]);
  assert.deepEqual(netWorthChange(sixMonths, 5), { delta: 42376.12, text: "+₱42,376.12 since Jul 31" });
  assert.equal(netWorthChange(sixMonths, 0), null, "index 0 has no change");

  const down = windowOf("2026-08", [250000.0, 246324.5]);
  assert.equal(netWorthChange(down, 1)?.text, "−₱3,675.50 since Aug 31");
  assert.equal(netWorthChange(windowOf("2026-12", [248376.12]), 0), null, "one-point window");
  assert.equal(netWorthChange(windowOf("2026-12", [248376.12]), 1), null, "one-point window, past the end");

  const allWindow = windowOf("2025-03", Array.from({ length: 22 }, (_, i) => 100000 + i * 1000));
  assert.ok(netWorthChange(allWindow, 21)?.text.endsWith("since Mar 31, 2025"), "All spanning years names the year");

  const flatAll = windowOf("2025-03", Array.from({ length: 22 }, () => 150000));
  const zero = netWorthChange(flatAll, 21);
  assert.equal(zero?.text, "₱0.00 since Mar 31, 2025");
  assert.equal(Object.is(zero?.delta, -0), false, "a zero change is +0, not -0");

  const tiny = windowOf("2026-07", [100.004, 100.0, 100.0, 100.0, 100.0, 100.0]);
  assert.equal(Object.is(netWorthChange(tiny, 5)?.delta, -0), false, "a rounded-away change is +0, not -0");

  const negative = windowOf("2026-07", [-24300.0, -23000.0, -21000.0, -18500.0, -15000.0, -12480.5]);
  assert.equal(netWorthChange(negative, 5)?.text, "+₱11,819.50 since Jul 31");
});

check("C4 netWorthRows", () => {
  const three = windowOf("2026-10", [200000, 205000, 210500.5]);
  const rows = netWorthRows(three, three);
  assert.deepEqual(rows.map((row) => row.key), ["2026-12", "2026-11", "2026-10"], "newest first");
  assert.equal(rows[0].meta, "Today");
  assert.equal("meta" in rows[1], false, "only today carries meta");
  assert.equal("meta" in rows[2], false, "only today carries meta");
  assert.equal(rows[2].delta, null, "the oldest point has no earlier month");
  assert.equal(rows[0].delta, 5500.5);
  assert.equal(rows[0].title, "December 2026");

  const nets = Array.from({ length: 20 }, (_, i) => 100000 + i * 1234.56 + (i % 3) * 77.77);
  const points = windowOf("2025-05", nets);
  const window = points.slice(-6);
  const windowRows = netWorthRows(points, window);
  assert.equal(windowRows.length, 6);
  assert.equal(windowRows[5].delta, roundMoney(points[14].net - points[13].net), "the oldest row reaches before the window");
  assert.notEqual(windowRows[5].delta, null);
  windowRows.forEach((row, position) => {
    const index = window.length - 1 - position;
    assert.equal(row.index, index, "index is the position in the window");
    assert.equal(window[row.index].key, row.key);
  });
});

check("C5 netWorthParts", () => {
  const noLent = netWorthParts({ assets: 250000, lent: 0, owed: 1623.88 });
  assert.deepEqual(noLent, [
    { key: "assets", label: "Assets", value: 250000 },
    { key: "owed", label: "Owed", value: 1623.88 },
  ]);
  const withLent = netWorthParts({ assets: 250000, lent: 8000, owed: 1623.88 });
  assert.deepEqual(withLent, [
    { key: "assets", label: "Assets", value: 250000 },
    { key: "lent", label: "Lent", value: 8000 },
    { key: "owed", label: "Owed", value: 1623.88 },
  ]);
});

check("C6 parseAmountsHidden / ranges", () => {
  assert.equal(parseAmountsHidden(undefined), true);
  assert.equal(parseAmountsHidden("true"), true);
  assert.equal(parseAmountsHidden("1"), true);
  assert.equal(parseAmountsHidden("false"), false);
  assert.equal(DEFAULT_NET_WORTH_RANGE, "6m");
  assert.deepEqual(NET_WORTH_RANGES.map((range) => range.value), ["6m", "12m", "all"]);
  assert.deepEqual(NET_WORTH_RANGES.map((range) => range.label), ["6 months", "12 months", "All"]);
});

check("C7 historyEmptyMessage", () => {
  assert.equal(
    historyEmptyMessage({ key: "2026-12" }),
    "Recur has records from December 2026 only. The line starts when December ends."
  );
  assert.equal(
    historyEmptyMessage({ key: "2027-01" }),
    "Recur has records from January 2027 only. The line starts when January ends."
  );
});

check("C8 layoutLine with baseline = values[0]", () => {
  const cases = {
    flat: [100000, 100000, 100000],
    "flat negative": [-12480.5, -12480.5],
    rising: [206000, 212000, 219000, 231000, 240000, 248376.12],
    "negative rising": [-24300, -22000, -18000, -12480.5],
    "huge, one centavo": [1000000, 1000000.01],
    crossing: [100, 90, 80, 110, 120],
  };
  Object.entries(cases).forEach(([name, values]) => {
    const layout = layoutLine({ values, slots: values.length, width: 339, height: 140, inset: 8, baseline: values[0] });
    const finite = (n, what) => assert.ok(Number.isFinite(n), `${name}: ${what} is finite (${n})`);
    layout.points.forEach(({ x, y }) => {
      finite(x, "point x");
      finite(y, "point y");
    });
    finite(layout.baselineY, "baselineY");
    layout.gridlines.forEach(({ value, y }) => {
      finite(value, "gridline value");
      finite(y, "gridline y");
    });
    ["linePath", "abovePath", "belowPath"].forEach((path) => {
      assert.doesNotMatch(layout[path], /NaN|Infinity/, `${name}: ${path} is clean`);
    });
    assert.equal(layout.points[0].y, layout.baselineY, `${name}: the first point sits on the baseline`);
    if (values.every((value) => value >= values[0])) {
      layout.points.forEach(({ y }, i) => {
        assert.ok(y <= layout.baselineY, `${name}: point ${i} is not drawn below the baseline`);
      });
    }
  });
});

check("C9 placeEndLabel / placeTick", () => {
  const chart = { width: 339, height: 140, inset: 8, topGutter: 14, fontSize: 12, gap: 6 };
  const labelFor = (values, slots, text) => {
    const { points } = layoutLine({ values, slots, width: chart.width, height: chart.height, inset: chart.inset, baseline: values[0] });
    return { last: points[points.length - 1], label: placeEndLabel({ text, points, ...chart }) };
  };
  const assertInside = (label, name) => {
    assert.ok(label.y <= chart.height, `${name}: the label stays above the tick row`);
    assert.ok(label.y - chart.fontSize >= -chart.topGutter, `${name}: the label stays inside the top gutter`);
  };

  const rising = [20000, 31000, 42000, 52000, 61000, 70000, 79000, 87000, 94000, 100000, 106500, 105450];
  const risingDip = labelFor(rising, rising.length, "+₱106,450.00");
  assert.equal(risingDip.label.anchor, "end", "a rising curve with a final dip: right-aligned");
  assert.equal(risingDip.label.x, risingDip.last.x, "a rising curve with a final dip: ends at the last dot");
  assert.ok(risingDip.label.y < risingDip.last.y, `a rising curve with a final dip: the label sits above the dot (${risingDip.label.y} < ${risingDip.last.y})`);
  assertInside(risingDip.label, "rising with a final dip");

  const falling = [150000, 149000, 147000, 144000, 140000, 134000, 126000, 116000, 104000, 90000, 74000, 75200];
  const fallingUptick = labelFor(falling, falling.length, "−₱74,800.00");
  assert.equal(fallingUptick.label.anchor, "end", "a falling curve with a final uptick: right-aligned");
  assert.ok(fallingUptick.label.y > fallingUptick.last.y, `a falling curve with a final uptick: the label sits below the dot (${fallingUptick.label.y} > ${fallingUptick.last.y})`);
  assertInside(fallingUptick.label, "falling with a final uptick");

  const partial = labelFor([100000, 104000, 109000], 12, "+₱9,000.00");
  assert.equal(partial.label.anchor, "start", "a partial curve: the label goes right of the dot");
  assert.ok(partial.label.x > partial.last.x, "a partial curve: the label starts after the dot");

  assert.deepEqual(placeTick({ text: "2027", x: chart.width - chart.inset, width: chart.width, fontSize: 10 }), { x: chart.width, anchor: "end" });
  assert.deepEqual(placeTick({ text: "2026", x: chart.inset, width: chart.width, fontSize: 10 }), { x: 0, anchor: "start" });
  assert.deepEqual(placeTick({ text: "O", x: chart.inset, width: chart.width, fontSize: 10 }), { x: chart.inset, anchor: "middle" });
  assert.deepEqual(placeTick({ text: "2026", x: 170, width: chart.width, fontSize: 10 }), { x: 170, anchor: "middle" }, "a mid-chart year stays centred");
});
