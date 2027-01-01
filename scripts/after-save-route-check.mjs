process.env.TZ = "Asia/Manila";
import assert from "node:assert/strict";
import { createRequire, registerHooks } from "node:module";

process.env.NODE_ENV = "production";

const root = new URL("../", import.meta.url);
const recorderUrl = new URL("./shims/expo-router-recorder.mjs", import.meta.url).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "expo-router") {
      return nextResolve(recorderUrl, context);
    }
    if (specifier.startsWith("@/")) {
      return nextResolve(new URL(`${specifier.slice(2)}.ts`, root).href, context);
    }
    return nextResolve(specifier, context);
  },
});

const { HOME_ORIGIN } = await import("../constants/formOrigin.ts");
const { fromHome } = await import("../utils/navigation/fromHome.ts");
const { afterSaveRoute } = await import("../utils/navigation/afterSaveRoute.ts");
const { leaveAfterSave } = await import("../utils/navigation/leaveAfterSave.ts");
const { isInPeriod } = await import("../utils/dateHelpers.ts");
const { parseMonth, parsePeriod, parseYear } = await import("../constants/periods.ts");
const { QUICK_ACTION_HREF } = await import("../constants/quickActions.ts");
const { smsShareHref } = await import("../utils/sms/smsShareHref.ts");
const { calls, reset } = await import("./shims/expo-router-recorder.mjs");

assert.equal(new Date(2026, 3, 1, 0, 30).getTimezoneOffset(), -480, "TZ not applied");

const ONE_OFF_DATE = "2026-03-15T10:00:00+08:00";
const route = (overrides) =>
  afterSaveRoute({ from: HOME_ORIGIN, isEditing: false, isRecurring: false, date: ONE_OFF_DATE, token: "t1", ...overrides });
const activity = (year, month, reset) => ({
  kind: "activity",
  href: { pathname: "/expenses", params: { year, month, period: "month", reset } },
});

// ---- Part D: the decision ----
assert.deepEqual(route({}), activity("2026", "2", "t1"), "D1: a Home one-off lands on its month, with exactly these params");
assert.deepEqual(
  route({ date: "2025-11-30T23:59:59.999+08:00" }),
  activity("2025", "10", "t1"),
  "D2: a prior-year entry lands on its own year and 0-based month"
);
assert.deepEqual(
  route({ date: "2026-04-01T00:30:00+08:00" }),
  activity("2026", "3", "t1"),
  "D3: 00:30 local on the 1st is April, though it is still March in UTC"
);
assert.deepEqual(route({ isRecurring: false }), activity("2026", "2", "t1"), "D4: an income from Home lands on Activity");
assert.deepEqual(route({ isRecurring: true }), { kind: "back" }, "D5: a recurring bill from Home goes back");
assert.deepEqual(route({ isEditing: true }), { kind: "back" }, "D6: an edit opened from Home goes back");
for (const from of [undefined, "", "widget"]) {
  assert.deepEqual(route({ from }), { kind: "back" }, `D7: from ${JSON.stringify(from)} goes back`);
}

const ORIGINS = [HOME_ORIGIN, undefined, "", "widget", "Home", "home "];
for (const from of ORIGINS) {
  for (const isEditing of [true, false]) {
    for (const isRecurring of [true, false]) {
      const expectsActivity = from === HOME_ORIGIN && !isEditing && !isRecurring;
      assert.equal(
        route({ from, isEditing, isRecurring }).kind,
        expectsActivity ? "activity" : "back",
        `D8: from ${JSON.stringify(from)} isEditing ${isEditing} isRecurring ${isRecurring}`
      );
    }
  }
}

const lazy = route({ isRecurring: true, date: "" });
assert.deepEqual(lazy, { kind: "back" }, "D9: a back result carries nothing");
assert.ok(!JSON.stringify(lazy).includes("NaN"), "D9: a back result never parses the date");
assert.equal(route({ isEditing: true, date: "garbage" }).kind, "back", "D9: an unparsable date on an edit is never read");

// ---- Part C: the landing is inside the view Activity opens on it ----
const monthEdgeDays = [];
for (let year = 2025; year <= 2027; year += 1) {
  for (let month = 0; month < 12; month += 1) {
    monthEdgeDays.push([year, month, 1], [year, month, new Date(year, month + 1, 0).getDate()]);
  }
}
const sweepDates = [];
for (const [year, month, day] of monthEdgeDays) {
  for (const [hours, minutes, seconds, ms] of [[0, 0, 0, 0], [12, 0, 0, 0], [23, 59, 59, 999]]) {
    sweepDates.push(new Date(year, month, day, hours, minutes, seconds, ms));
  }
}
sweepDates.push(new Date("2026-01-01T00:30:00+08:00"));
for (const entry of sweepDates) {
  const landing = route({ date: entry.toISOString() }).href.params;
  const label = `${entry.toISOString()} (local ${entry.getFullYear()}-${entry.getMonth()})`;
  assert.equal(landing.month, String(entry.getMonth()), `C1: ${label} lands on the local 0-based month`);
  assert.equal(parseMonth(landing.month), entry.getMonth(), `C2: ${label} month survives parseMonth`);
  assert.ok(
    isInPeriod(entry, parseYear(landing.year), parseMonth(landing.month), parsePeriod(landing.period)),
    `C3: ${label} is in the view Activity opens on its landing`
  );
}

// ---- Part O: the Home origin and the hrefs that are not Home ----
assert.equal(fromHome("/income/add"), "/income/add?from=home", "O1: the wire value on a bare href");
assert.equal(fromHome("/expense/add?type=regular"), "/expense/add?type=regular&from=home", "O2: the wire value after a query");
for (const [action, href] of Object.entries(QUICK_ACTION_HREF)) {
  const tagged = new URL(fromHome(href), "http://x");
  const own = new URL(href, "http://x");
  assert.equal(tagged.pathname, own.pathname, `O3: ${action} keeps its path`);
  assert.equal(tagged.searchParams.get("from"), HOME_ORIGIN, `O3: ${action} carries the Home origin`);
  for (const [key, value] of own.searchParams) {
    assert.equal(tagged.searchParams.get(key), value, `O3: ${action} keeps its ${key} param`);
  }
}
for (const action of ["expense", "income"]) {
  const from = new URL(fromHome(QUICK_ACTION_HREF[action]), "http://x").searchParams.get("from") ?? undefined;
  assert.equal(route({ from }).kind, "activity", `O4: a one-off ${action} opened by fromHome lands on Activity`);
}
const EXPENSE_SMS = "You have sent PHP 1,500.00 to JUAN DELA CRUZ 09171234567 on 11-20-2026 03:15 PM. Ref. No. 1234567890123.";
const INCOME_SMS = "You have received PHP 1,000.00 of GCash from MARIA SANTOS 09181234567. Ref. No. 9876543210.";
const untagged = {
  "quick-add expense": QUICK_ACTION_HREF.expense,
  "quick-add income": QUICK_ACTION_HREF.income,
  "shared expense SMS": smsShareHref(EXPENSE_SMS),
  "shared income SMS": smsShareHref(INCOME_SMS),
};
assert.ok(untagged["shared expense SMS"].startsWith("/expense/add"), "O5: the expense SMS opens the expense form");
assert.ok(untagged["shared income SMS"].startsWith("/income/add"), "O5: the income SMS opens the income form");
for (const [name, href] of Object.entries(untagged)) {
  const from = new URL(href, "http://x").searchParams.get("from") ?? undefined;
  assert.equal(from, undefined, `O6: ${name} carries no origin`);
  assert.deepEqual(route({ from }), { kind: "back" }, `O6: ${name} keeps returning to where it was`);
}

// ---- Part R: the real expo-router reducers ----
const require = createRequire(import.meta.url);
const build = "../node_modules/expo-router/build";
const { resolveNavigationDestination } = require(`${build}/global-state/resolveNavigationDestination.js`);
const { indexNavigationTree, resolveOrigin, reduceNavigationTree } = require(
  `${build}/global-state/reduceNavigationTree.js`
);
const { StackRouter } = require(`${build}/react-navigation/routers/StackRouter.js`);
const { TabRouter } = require(`${build}/react-navigation/routers/TabRouter.js`);

const ROOT_KEY = "navigator:root";
const SLOT_KEY = "navigator:1";
const TABS_KEY = "navigator:2";
const SLOT_ROUTES = ["(tabs)", "expense/add"];
const TAB_ROUTES = ["index", "expenses"];

const routeNode = {
  type: "layout",
  route: "",
  contextKey: "./_layout.tsx",
  loadRoute: () => ({ unstable_settings: { anchor: "(tabs)" } }),
  children: [
    {
      type: "layout",
      route: "(tabs)",
      contextKey: "./(tabs)/_layout.tsx",
      loadRoute: () => ({}),
      children: TAB_ROUTES.map((name) => ({
        type: "route",
        route: name,
        contextKey: `./(tabs)/${name}.tsx`,
        loadRoute: () => ({}),
        children: [],
      })),
    },
    { type: "route", route: "expense/add", contextKey: "./expense/add.tsx", loadRoute: () => ({}), children: [] },
  ],
};

function entryFor(router, routeNames) {
  return {
    reduce: (state, action) =>
      router.getStateForAction(state, action, { routeNames, routeParamList: {}, routeGetIdList: {} }),
  };
}

const registry = new Map([
  [ROOT_KEY, entryFor(StackRouter({}), ["__root"])],
  [SLOT_KEY, entryFor(StackRouter({}), SLOT_ROUTES)],
  [TABS_KEY, entryFor(TabRouter({}), TAB_ROUTES)],
]);

const STALE_FILTERS = { segment: "paid", category: "Food", type: "income", period: "year", year: "2025", month: "7" };

function startState() {
  return {
    stale: false,
    type: "stack",
    key: ROOT_KEY,
    routeKeySeq: 2,
    index: 0,
    routeNames: ["__root"],
    routes: [
      {
        key: "__root:1",
        name: "__root",
        params: {},
        state: {
          stale: false,
          type: "stack",
          key: SLOT_KEY,
          routeKeySeq: 3,
          index: 1,
          routeNames: SLOT_ROUTES,
          routes: [
            {
              key: "(tabs):1",
              name: "(tabs)",
              params: {},
              state: {
                stale: false,
                type: "tab",
                key: TABS_KEY,
                routeKeySeq: 2,
                index: 0,
                routeNames: TAB_ROUTES,
                history: [{ type: "route", key: "index:1" }],
                routes: [
                  { key: "index:1", name: "index", params: {} },
                  { key: "expenses:1", name: "expenses", params: STALE_FILTERS },
                ],
              },
            },
            { key: "expense/add:1", name: "expense/add", params: { from: HOME_ORIGIN } },
          ],
        },
      },
    ],
  };
}

function dispatchToLanding(type, params) {
  const state = startState();
  const targetState = {
    routes: [
      {
        name: "__root",
        state: { routes: [{ name: "(tabs)", state: { routes: [{ name: "expenses", params }] } }] },
      },
    ],
  };
  const action = resolveNavigationDestination({
    targetState,
    navigationState: state,
    routeNode,
    registry,
    action: { type, payload: {} },
    withAnchor: false,
  });
  const tree = indexNavigationTree(state);
  const origin = resolveOrigin(tree.rootNode, tree.nodes, registry, undefined);
  const reduction = reduceNavigationTree(action, registry, { origin, tree });
  assert.ok(reduction.handled, `R0: ${type} to Activity was not handled`);
  const slot = reduction.nextState.routes[0].state;
  return { slot, tabs: slot.routes.find((entry) => entry.name === "(tabs)").state };
}

const landing = route({}).href.params;
const popped = dispatchToLanding("POP_TO", landing);
assert.deepEqual(
  popped.slot.routes.map((entry) => entry.name),
  ["(tabs)"],
  "R1: POP_TO leaves the tabs alone in the slot, so the form is off the stack"
);
assert.equal(popped.tabs.routes[popped.tabs.index].name, "expenses", "R2: Activity is the focused tab");
assert.deepEqual(
  popped.tabs.routes[popped.tabs.index].params,
  landing,
  "R3: Activity carries exactly the landing params, with no leftover segment, category or type"
);
assert.deepEqual(
  popped.tabs.history.map((entry) => popped.tabs.routes.find((tab) => tab.key === entry.key).name),
  ["index", "expenses"],
  "R4: the tab history is Home then Activity"
);

const tabRouter = TabRouter({});
const goBack = tabRouter.getStateForAction(
  popped.tabs,
  { type: "GO_BACK" },
  { routeNames: TAB_ROUTES, routeParamList: {}, routeGetIdList: {} }
);
assert.ok(goBack, "R5: GO_BACK from Activity is handled");
assert.equal(goBack.state.routes[goBack.state.index].name, "index", "R5: going back from Activity focuses Home");

const navigated = dispatchToLanding("NAVIGATE", landing);
assert.deepEqual(
  navigated.slot.routes.map((entry) => entry.name),
  ["(tabs)", "expense/add", "(tabs)"],
  "R6: NAVIGATE keeps the form and stacks a second (tabs) over it"
);

// ---- Part L: the dispatcher ----
const realNow = Date.now;
function save(saved, now) {
  reset();
  Date.now = () => now;
  try {
    leaveAfterSave({ from: HOME_ORIGIN, isEditing: false, isRecurring: false, date: ONE_OFF_DATE, ...saved });
  } finally {
    Date.now = realNow;
  }
  return calls.map((call) => ({ ...call }));
}

const FROZEN = 1_700_000_000_000;
assert.deepEqual(
  save({}, FROZEN),
  [{ method: "dismissTo", args: [{ pathname: "/expenses", params: { year: "2026", month: "2", period: "month", reset: String(FROZEN) } }] }],
  "L1: a Home one-off makes exactly one dismissTo to Activity"
);
for (const [name, saved] of [
  ["a recurring bill from Home", { isRecurring: true }],
  ["an edit from Home", { isEditing: true }],
  ["a form with no origin", { from: undefined }],
  ["a form from the widget", { from: "widget" }],
]) {
  assert.deepEqual(save(saved, FROZEN), [{ method: "back", args: [] }], `L2: ${name} makes exactly one back`);
}
const firstReset = save({}, FROZEN)[0].args[0].params.reset;
const secondReset = save({}, FROZEN + 1)[0].args[0].params.reset;
assert.notEqual(firstReset, secondReset, "L3: two saves get different reset tokens");

console.log("after-save-route-check: ok");
