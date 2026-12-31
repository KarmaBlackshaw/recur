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
const { focusedRouteKeys } = await import("../utils/navigation/focusedRouteKeys.ts");
const { returnToOrigin } = await import("../utils/navigation/returnToOrigin.ts");
const { parkedDraftStep } = await import("../utils/navigation/parkedDraftStep.ts");

const stack = (index, ...routes) => ({ type: "stack", index, routes });
const tab = (index, ...routes) => ({ type: "tab", index, routes });
const route = (key, state) => (state === undefined ? { key } : { key, state });

const home = route("home");
const recurring = route("recurring");
const tabsAt = (index) => route("tabs", tab(index, home, recurring));
const transfer = route("transfer");
const templates = route("templates");
const edit = route("edit");
const expense = route("expense");

assert.deepEqual(focusedRouteKeys(undefined), []);
assert.deepEqual(focusedRouteKeys(stack(0, tabsAt(0))), ["tabs", "home"]);
assert.deepEqual(focusedRouteKeys(stack(1, tabsAt(0), transfer)), ["transfer"]);
assert.deepEqual(focusedRouteKeys({ type: "stack", routes: [route("a"), route("b")] }), ["b"]);
assert.deepEqual(focusedRouteKeys(stack(0)), []);
assert.deepEqual(focusedRouteKeys(stack(5, route("a"), route("b"))), []);
assert.deepEqual(focusedRouteKeys(stack(1, route("a"), { state: tab(0, home) })), []);
assert.deepEqual(focusedRouteKeys(stack(0, route("tabs"))), ["tabs"]);
assert.deepEqual(
  focusedRouteKeys(
    stack(0, route("tabs", tab(1, home, route("recurring", stack(1, route("detail"), route("detail2")))))),
  ),
  ["tabs", "recurring", "detail2"],
);

const origin = ["tabs", "home"];
assert.equal(returnToOrigin(stack(1, tabsAt(0), transfer), origin), "away");
assert.equal(returnToOrigin(stack(2, tabsAt(0), transfer, templates), origin), "away");
assert.equal(returnToOrigin(stack(3, tabsAt(0), transfer, templates, edit), origin), "away");
assert.equal(returnToOrigin(stack(1, tabsAt(0), transfer), origin), "away");
assert.equal(returnToOrigin(stack(0, tabsAt(0)), origin), "back");
assert.equal(returnToOrigin(stack(0, tabsAt(1)), origin), "gone");
assert.equal(returnToOrigin(stack(2, tabsAt(0), transfer, expense), origin), "away");
assert.equal(returnToOrigin(stack(0, tabsAt(0)), []), "gone");
assert.equal(returnToOrigin(undefined, []), "gone");
assert.equal(returnToOrigin(undefined, origin), "away");
assert.equal(returnToOrigin(stack(0, tabsAt(0)), ["bill"]), "gone");
assert.equal(returnToOrigin(stack(1, tabsAt(0), route("bill-2")), ["bill-1"]), "gone");
assert.equal(returnToOrigin(stack(1, route("bill"), transfer), ["bill"]), "away");
assert.equal(returnToOrigin({ type: "stack", routes: [route("bill"), transfer] }, ["bill"]), "away");
assert.equal(returnToOrigin(stack(0, route("tabs", tab(0, home)), route("bill")), ["bill"]), "gone");

const detailOrigin = ["tabs", "recurring", "detail"];
const recurringStack = (state) => stack(0, route("tabs", tab(1, home, route("recurring", state))));
assert.equal(returnToOrigin(recurringStack(stack(1, route("detail"), route("other"))), detailOrigin), "away");
assert.equal(returnToOrigin(recurringStack(stack(0, route("detail"))), detailOrigin), "back");
assert.equal(returnToOrigin(stack(1, tabsAt(1), transfer), detailOrigin), "away");

const deepOrigin = ["tabs", "home", "x"];
assert.equal(returnToOrigin(stack(0, route("tabs", tab(0, home))), deepOrigin), "away");
assert.equal(
  returnToOrigin(stack(0, route("tabs", tab(0, route("home", stack(0, route("y")))))), deepOrigin),
  "gone",
);
assert.equal(
  returnToOrigin({ type: "drawer", index: 1, routes: [route("a"), route("b")] }, ["a"]),
  "gone",
);
assert.equal(returnToOrigin({ index: 1, routes: [route("a"), route("b")] }, ["a"]), "gone");

const stepAll = (results) => {
  let hasLeft = false;
  return results.map((result) => {
    const step = parkedDraftStep(result, hasLeft);
    hasLeft = step.hasLeft;
    return step.action;
  });
};
assert.deepEqual(parkedDraftStep("away", false), { action: "wait", hasLeft: true });
assert.deepEqual(parkedDraftStep("away", true), { action: "wait", hasLeft: true });
assert.deepEqual(parkedDraftStep("back", false), { action: "wait", hasLeft: false });
assert.deepEqual(parkedDraftStep("back", true), { action: "restore", hasLeft: true });
assert.deepEqual(parkedDraftStep("gone", false), { action: "drop", hasLeft: false });
assert.deepEqual(parkedDraftStep("gone", true), { action: "drop", hasLeft: true });
assert.deepEqual(stepAll(["back", "away", "away", "back"]), ["wait", "wait", "wait", "restore"]);

console.log("pay-return-check passed");
