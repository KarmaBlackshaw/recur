import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { nextWarmLinkGate } from "../utils/navigation/nextWarmLinkGate.ts";

process.env.NODE_ENV = "production";

const require = createRequire(import.meta.url);
const build = "../node_modules/expo-router/build";
const { resolveNavigationDestination } = require(`${build}/global-state/resolveNavigationDestination.js`);
const { indexNavigationTree, resolveOrigin, reduceNavigationTree } = require(
  `${build}/global-state/reduceNavigationTree.js`
);
const { StackRouter } = require(`${build}/react-navigation/routers/StackRouter.js`);

const ROOT_KEY = "navigator:root";
const SLOT_KEY = "navigator:1";
const TARGET = "expense/[id]";

const routeNode = {
  type: "layout",
  route: "",
  contextKey: "./_layout.tsx",
  loadRoute: () => ({ unstable_settings: { anchor: "(tabs)" } }),
  children: [
    { type: "layout", route: "(tabs)", contextKey: "./(tabs)/_layout.tsx", loadRoute: () => ({}), children: [] },
    { type: "route", route: TARGET, contextKey: "./expense/[id].tsx", loadRoute: () => ({}), children: [] },
    { type: "route", route: "account/[id]", contextKey: "./account/[id].tsx", loadRoute: () => ({}), children: [] },
  ],
};

const slotRouteNames = routeNode.children.map((child) => child.route);

const seededState = {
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
        routeKeySeq: 2,
        index: 0,
        routeNames: slotRouteNames,
        routes: [{ key: "(tabs):1-1", name: "(tabs)", params: {} }],
      },
    },
  ],
};

const targetState = {
  routes: [{ name: "__root", state: { routes: [{ name: TARGET, params: { id: "7" } }] } }],
};

function stackEntry(routeNames) {
  const router = StackRouter({});
  return { reduce: (state, action) => router.getStateForAction(state, action, { routeNames, routeGetIdList: {} }) };
}

function registryFor(isMounted) {
  const registry = new Map([[ROOT_KEY, stackEntry(["__root"])]]);
  if (isMounted) {
    registry.set(SLOT_KEY, stackEntry(slotRouteNames));
  }
  return registry;
}

function resolvePush(state, registry, withAnchor) {
  return resolveNavigationDestination({
    targetState,
    navigationState: state,
    routeNode,
    registry,
    action: { type: "PUSH", payload: {} },
    withAnchor,
  });
}

function dispatchPush(state, registry) {
  const action = resolvePush(state, registry, false);
  const tree = indexNavigationTree(state);
  const origin = resolveOrigin(tree.rootNode, tree.nodes, registry, undefined);
  const reduction = reduceNavigationTree(action, registry, { origin, tree });
  assert.ok(reduction.handled, `PUSH ${TARGET} was not handled`);
  return reduction.nextState;
}

function describeRoot(state) {
  return state.routes
    .map((route) => `${route.name}[${(route.state?.routes ?? []).map((child) => child.name).join(", ")}]`)
    .join(", ");
}

// ---- Part U: expo-router 58.0.30 PUSH before and after the root Stack registers ----
assert.equal(
  describeRoot(dispatchPush(seededState, registryFor(false))),
  `__root[(tabs)], __root[${TARGET}]`,
  "U1: an unmounted PUSH adds a second __root slot"
);
assert.equal(
  describeRoot(dispatchPush(seededState, registryFor(true))),
  `__root[(tabs), ${TARGET}]`,
  "U2: a mounted PUSH lands in the existing slot"
);
assert.equal(
  JSON.stringify(resolvePush(seededState, registryFor(true), true)),
  JSON.stringify(resolvePush(seededState, registryFor(true), false)),
  "U3: withAnchor does not change a mounted PUSH"
);

// ---- Part G: a warm link taken before <Stack/> mounts ----
const link = { href: `/${TARGET}`, isPush: true };
let gate = { isAppMounted: false, held: null };
let navState = seededState;
for (const [event, isMounted] of [
  [{ type: "link", link }, false],
  [{ type: "mounted" }, true],
]) {
  const next = nextWarmLinkGate(gate, event);
  gate = next.gate;
  if (next.dispatch) {
    navState = dispatchPush(navState, registryFor(isMounted));
  }
}
const slots = navState.routes.filter((route) => route.name === "__root");
if (slots.length !== 1) {
  assert.fail(`G: ${slots.length} __root slots: ${describeRoot(navState)}`);
}
assert.equal(describeRoot(navState), `__root[(tabs), ${TARGET}]`, "G: the held link opens over Home in one slot");

// ---- Part T: gate transitions ----
const linkA = { href: "/a", isPush: true };
const linkB = { href: "/b", isPush: false };
const mountedGate = { isAppMounted: true, held: null };

const whileMounted = nextWarmLinkGate(mountedGate, { type: "link", link: linkA });
assert.equal(whileMounted.gate, mountedGate, "T1: a link while mounted keeps the same gate");
assert.equal(whileMounted.dispatch, linkA, "T1: a link while mounted dispatches at once");

const whileUnmounted = nextWarmLinkGate({ isAppMounted: false, held: linkA }, { type: "link", link: linkB });
assert.deepEqual(whileUnmounted, { gate: { isAppMounted: false, held: linkB }, dispatch: null }, "T2: held, latest wins");

const onMount = nextWarmLinkGate({ isAppMounted: false, held: linkA }, { type: "mounted" });
assert.deepEqual(onMount, { gate: { isAppMounted: true, held: null }, dispatch: linkA }, "T3: mount dispatches the held link");

const onUnmount = nextWarmLinkGate({ isAppMounted: true, held: linkA }, { type: "unmounted" });
assert.deepEqual(onUnmount, { gate: { isAppMounted: false, held: null }, dispatch: null }, "T4: unmount drops the held link");

const dispatched = [];
let sequence = { isAppMounted: false, held: null };
for (const event of [{ type: "link", link: linkA }, { type: "link", link: linkB }, { type: "mounted" }]) {
  const next = nextWarmLinkGate(sequence, event);
  sequence = next.gate;
  if (next.dispatch) {
    dispatched.push(next.dispatch);
  }
}
assert.deepEqual(dispatched, [linkB], "T5: two links before mount dispatch only the latest");

assert.deepEqual(
  nextWarmLinkGate({ isAppMounted: false, held: null }, { type: "mounted" }),
  { gate: { isAppMounted: true, held: null }, dispatch: null },
  "T6: mount with nothing held dispatches nothing"
);

console.log("warm-link-check: ok");
