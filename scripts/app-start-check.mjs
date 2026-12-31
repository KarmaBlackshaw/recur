import "./shims/register.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const scratchRoot = path.join(import.meta.dirname, "..", ".scratch");
fs.mkdirSync(scratchRoot, { recursive: true });
const directory = fs.mkdtempSync(path.join(scratchRoot, "app-start-check-"));

function cleanUp() {
  fs.rmSync(directory, { recursive: true, force: true });
  if (fs.readdirSync(scratchRoot).length === 0) {
    fs.rmdirSync(scratchRoot);
  }
}

process.on("unhandledRejection", (error) => {
  console.error(error);
  cleanUp();
  process.exit(1);
});

const { configureSqlite, failNext, openDatabaseAsync, openHandleCount } = await import("./shims/expo-sqlite.mjs");

try {
  // ---- Seed: App lock saved on, after 5 minutes ----
  const seed = await openDatabaseAsync("recur.db", {}, directory);
  await seed.execAsync("CREATE TABLE prefs (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)");
  await seed.runAsync("INSERT INTO prefs (key, value) VALUES (?, ?)", ["appLockEnabled", "true"]);
  await seed.runAsync("INSERT INTO prefs (key, value) VALUES (?, ?)", ["appLockAfterMinutes", "5"]);
  await seed.closeAsync();
  assert.equal(openHandleCount(), 0, "seed: the seeding handle is closed");
  configureSqlite({ directory });

  // ---- Part R: a failed start must not resolve ----
  const { startDatabase } = await import("../db/startup.ts");
  failNext(/busy_timeout/);
  const [failedStart] = await Promise.allSettled([startDatabase()]);
  if (failedStart.status === "fulfilled") {
    assert.fail(
      `failed start resolved ${JSON.stringify(failedStart.value)}: App lock reads off though the saved pref is on`
    );
  }
  assert.match(String(failedStart.reason), /busy_timeout/, "failed start: rejects with the open's error");
  assert.equal(openHandleCount(), 0, "failed start: the half-opened handle was closed");

  // ---- Part 2: real node:sqlite fault, then retry, on one module graph ----
  const { cacheResolved } = await import("../utils/cacheResolved.ts");
  const { startupReducer } = await import("../utils/startup/startupReducer.ts");
  const { startupScreen } = await import("../utils/startup/startupScreen.ts");

  let calls = 0;
  const start = cacheResolved(async () => {
    calls += 1;
    return startDatabase();
  });

  failNext(/busy_timeout/);
  const results = await Promise.allSettled([start(), start()]);
  for (const result of results) {
    assert.equal(result.status, "rejected", "concurrent failing open: both callers reject");
  }
  assert.equal(results[0].reason, results[1].reason, "concurrent failing open: both callers get the same error");
  assert.equal(calls, 1, "concurrent failing open: one attempt for both callers");
  assert.equal(openHandleCount(), 0, "concurrent failing open: no handle is left open");
  let state = startupReducer({ phase: "starting" }, { type: "failed" });
  const repeated = startupReducer(state, { type: "failed" });
  assert.equal(repeated, state, "concurrent failing open: a second failed returns the same state");
  assert.equal(startupScreen(repeated, true).kind, "failed", "concurrent failing open: the failed screen shows");

  failNext(/SELECT value FROM prefs WHERE key = \?/);
  await assert.rejects(start(), /SELECT value FROM prefs/, "pref read fails: the start rejects");
  assert.equal(calls, 2, "pref read fails: a second attempt ran");
  assert.equal(openHandleCount(), 1, "pref read fails: the opened handle stays cached");
  state = startupReducer(state, { type: "retry" });
  assert.deepEqual(state, { phase: "failed", isRetrying: true }, "pref read fails: retry marks the attempt");
  state = startupReducer(state, { type: "failed" });
  assert.deepEqual(state, { phase: "failed", isRetrying: false }, "pref read fails: the failed retry settles");

  const a = start();
  const b = start();
  const [first, second] = await Promise.all([a, b]);
  assert.equal(first, second, "concurrent retry: both callers get the same prefs object");
  assert.equal(calls, 3, "concurrent retry: one attempt for both callers");
  assert.deepEqual(first, { isEnabled: true, lockAfterMinutes: 5 }, "concurrent retry: the saved prefs are read");
  assert.equal(openHandleCount(), 1, "concurrent retry: still one open handle");
  state = startupReducer(state, { type: "retry" });
  state = startupReducer(state, { type: "succeeded", lockPrefs: first });
  const appScreen = startupScreen(state, true);
  assert.equal(appScreen.kind, "app", "concurrent retry: the app mounts");
  assert.equal(appScreen.lockPrefs.isEnabled, true, "concurrent retry: the app mounts with App lock on");

  const cached = await start();
  assert.equal(cached, first, "cached: a later start returns the same prefs object");
  assert.equal(calls, 3, "cached: no new attempt");
  assert.equal(openHandleCount(), 1, "cached: still one open handle");
  const { getDB } = await import("../db/schema.ts");
  const db = await getDB();
  await db.closeAsync();
  assert.equal(openHandleCount(), 0, "cached: the handle is closed at the end");

  // ---- Part 1: pure helpers ----
  const { parseLockAfter } = await import("../utils/appLock/parseLockAfter.ts");

  assert.equal(
    startupScreen(startupReducer({ phase: "starting" }, { type: "failed" }), true).kind,
    "failed",
    "a failed start shows the failed screen, never the app"
  );

  const on = { isEnabled: true, lockAfterMinutes: 5 };
  const off = { isEnabled: false, lockAfterMinutes: 1 };
  const later = { isEnabled: false, lockAfterMinutes: 0 };
  const states = () => [
    { phase: "starting" },
    { phase: "failed", isRetrying: false },
    { phase: "failed", isRetrying: true },
    { phase: "ready", lockPrefs: on },
    { phase: "ready", lockPrefs: off },
  ];
  const events = [{ type: "succeeded", lockPrefs: later }, { type: "failed" }, { type: "retry" }];

  for (const from of states()) {
    for (const event of events) {
      const next = startupReducer(from, event);
      const label = `${JSON.stringify(from)} + ${JSON.stringify(event)}`;
      if (from.phase === "ready") {
        assert.equal(next, from, `${label}: a ready state never changes`);
      }
      for (const isFontReady of [true, false]) {
        const screen = startupScreen(next, isFontReady);
        if (screen.kind === "app") {
          assert.equal(next.phase, "ready", `${label}: the app shows only when ready`);
          assert.equal(screen.lockPrefs, next.lockPrefs, `${label}: the app gets the started prefs`);
        }
        if (!isFontReady) {
          assert.equal(screen.kind, "splash", `${label}: the splash stays until the fonts load`);
        }
        if (isFontReady && next.phase === "failed") {
          assert.deepEqual(
            screen,
            { kind: "failed", isRetrying: next.isRetrying },
            `${label}: a failed or retrying start shows the failed screen`
          );
        }
      }
    }
  }

  const rows = [
    [{ phase: "starting" }, { type: "succeeded", lockPrefs: on }, { phase: "ready", lockPrefs: on }],
    [{ phase: "starting" }, { type: "failed" }, { phase: "failed", isRetrying: false }],
    [{ phase: "starting" }, { type: "retry" }, "same"],
    [{ phase: "failed", isRetrying: false }, { type: "retry" }, { phase: "failed", isRetrying: true }],
    [{ phase: "failed", isRetrying: false }, { type: "succeeded", lockPrefs: on }, { phase: "ready", lockPrefs: on }],
    [{ phase: "failed", isRetrying: false }, { type: "failed" }, "same"],
    [{ phase: "failed", isRetrying: true }, { type: "succeeded", lockPrefs: on }, { phase: "ready", lockPrefs: on }],
    [{ phase: "failed", isRetrying: true }, { type: "failed" }, { phase: "failed", isRetrying: false }],
    [{ phase: "failed", isRetrying: true }, { type: "retry" }, "same"],
    [{ phase: "ready", lockPrefs: on }, { type: "succeeded", lockPrefs: off }, "same"],
    [{ phase: "ready", lockPrefs: on }, { type: "failed" }, "same"],
    [{ phase: "ready", lockPrefs: on }, { type: "retry" }, "same"],
  ];
  for (const [from, event, expected] of rows) {
    const next = startupReducer(from, event);
    const label = `table ${JSON.stringify(from)} + ${event.type}`;
    if (expected === "same") {
      assert.equal(next, from, `${label}: returns the same state object`);
    } else {
      assert.deepEqual(next, expected, label);
    }
  }

  const doubleRetry = startupReducer({ phase: "failed", isRetrying: false }, { type: "retry" });
  assert.equal(startupReducer(doubleRetry, { type: "retry" }), doubleRetry, "a double retry runs one attempt");

  let locked = startupReducer({ phase: "starting" }, { type: "succeeded", lockPrefs: on });
  for (const event of [...events, { type: "succeeded", lockPrefs: off }]) {
    locked = startupReducer(locked, event);
    assert.equal(locked.lockPrefs.isEnabled, true, `App lock stays on after ${event.type}`);
    assert.equal(startupScreen(locked, true).lockPrefs, on, `the app keeps the first started prefs after ${event.type}`);
  }

  assert.equal(parseLockAfter(null), 1, "parseLockAfter: nothing saved falls back to 1");
  assert.equal(parseLockAfter("7"), 1, "parseLockAfter: an unknown option falls back to 1");
  assert.equal(parseLockAfter(""), 0, "parseLockAfter: an empty value reads as Immediately, as before the move");
  assert.equal(parseLockAfter("0"), 0, "parseLockAfter: Immediately is kept");
  assert.equal(parseLockAfter("5"), 5, "parseLockAfter: 5 minutes is kept");
} finally {
  cleanUp();
}

console.log("app-start-check: ok");
