import assert from "node:assert/strict";
import "./shims/register.mjs";
import fs from "node:fs";
import path from "node:path";

const scratchRoot = path.join(import.meta.dirname, "..", ".scratch");
fs.mkdirSync(scratchRoot, { recursive: true });
const directory = fs.mkdtempSync(path.join(scratchRoot, "db-init-check-"));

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

const { configureSqlite, failNext, failNextClose, openHandleCount } = await import("./shims/expo-sqlite.mjs");
const { cacheResolved } = await import("../utils/cacheResolved.ts");

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  // ---- Part 1: cacheResolved ----
  {
    let calls = 0;
    const get = cacheResolved(async () => {
      calls += 1;
      await delay(5);
      return { calls };
    });
    const [first, second] = await Promise.all([get(), get()]);
    assert.equal(calls, 1, "sharing: two concurrent callers run load once");
    assert.equal(first, second, "sharing: both callers get the same value");
    assert.equal(await get(), first, "success cached: a later call returns the cached value");
    assert.equal(calls, 1, "success cached: load is not called again");
  }

  {
    const failure = new Error("shared failure");
    let calls = 0;
    const get = cacheResolved(async () => {
      calls += 1;
      await delay(5);
      if (calls === 1) {
        throw failure;
      }
      return "recovered";
    });
    const results = await Promise.allSettled([get(), get()]);
    assert.equal(calls, 1, "shared rejection: one load for both callers");
    for (const result of results) {
      assert.equal(result.status, "rejected", "shared rejection: both callers reject");
      assert.equal(result.reason, failure, "shared rejection: both callers get the same error");
    }
    assert.equal(await get(), "recovered", "retry after a rejection: the next call runs load again and resolves");
    assert.equal(calls, 2, "retry after a rejection: load ran a second time");
    assert.equal(await get(), "recovered", "retry after a rejection: the success is cached");
    assert.equal(calls, 2, "retry after a rejection: the cached success does not call load again");
  }

  {
    let calls = 0;
    const get = cacheResolved(() => {
      calls += 1;
      if (calls === 1) {
        throw new Error("synchronous failure");
      }
      return Promise.resolve("recovered");
    });
    await assert.rejects(get(), /synchronous failure/, "sync throw: the first call rejects");
    assert.equal(await get(), "recovered", "sync throw: the failure is not cached, the next call runs load again");
    assert.equal(calls, 2, "sync throw: load ran a second time");
  }

  // Not a pin on the `cached === pending` guard: every waiter on a failed attempt resumes in one
  // microtask drain, before any new get() can start a retry, so an unconditional clear passes too.
  {
    const failure = new Error("slow failure");
    let calls = 0;
    const get = cacheResolved(async () => {
      calls += 1;
      if (calls === 1) {
        await delay(5);
        throw failure;
      }
      await delay(20);
      return "retried";
    });
    const firstCall = get();
    const secondCall = get();
    let retry = null;
    let during = null;
    const startRetry = async () => {
      await assert.rejects(firstCall, failure, "retry after a shared failure: the slow call rejects");
      retry = get();
      during = get();
    };
    await Promise.all([
      startRetry(),
      assert.rejects(secondCall, failure, "retry after a shared failure: the sharing call rejects"),
    ]);
    assert.equal(await retry, "retried", "retry after a shared failure: the retry resolves");
    assert.equal(await during, "retried", "retry after a shared failure: a caller during the retry shares its promise");
    assert.equal(calls, 2, "retry after a shared failure: load ran twice in total");
  }

  // ---- Part 2: getDB on the real db/schema.ts over the node:sqlite shim ----
  configureSqlite({ directory });
  const { getDB } = await import("../db/schema.ts");

  // getDB is a singleton, so this is ONE module graph and the order matters:
  // (1) busy_timeout fault, (2) busy_timeout + close fault, (3) late fault after the tables and both
  // migrations ran, (4) the success and caching assertions. The retry after (3) is the first getDB()
  // that resolves, so it runs the real initDatabase over tables the failed attempt already created.
  failNext(/busy_timeout/);
  await assert.rejects(getDB(), /busy_timeout/, "failed start: getDB rejects with the original error");
  assert.equal(openHandleCount(), 0, "failed start: the half-opened handle was closed");

  const loggedErrors = [];
  const originalConsoleError = console.error;
  console.error = (...args) => {
    loggedErrors.push(args);
  };
  try {
    failNext(/busy_timeout/);
    failNextClose();
    await assert.rejects(getDB(), /busy_timeout/, "throwing close: the original error is rethrown, not the close error");
  } finally {
    console.error = originalConsoleError;
  }
  assert.equal(loggedErrors.length, 1, "throwing close: the close failure is logged once");
  assert.equal(openHandleCount(), 0, "throwing close: the handle is closed for real");

  failNext(/DELETE FROM card_bills WHERE account_id NOT IN/);
  await assert.rejects(getDB(), /DELETE FROM card_bills/, "late fault: getDB rejects with the original error");
  assert.equal(openHandleCount(), 0, "late fault: the main handle and both migration connections are closed");

  const db = await getDB();
  assert.equal(openHandleCount(), 1, "retry after a late fault: one handle is open");
  const tables = await db.getAllAsync("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");
  const tableNames = tables.map((row) => row.name);
  for (const name of ["expenses", "account_transactions", "expense_months", "card_bills"]) {
    assert.ok(tableNames.includes(name), `retry after a late fault: table ${name} exists`);
  }
  const duplicates = await db.getAllAsync(
    "SELECT name, COUNT(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' GROUP BY name HAVING COUNT(*) > 1"
  );
  assert.deepEqual(duplicates, [], "retry after a late fault: no table is listed twice in sqlite_master");

  assert.equal(await getDB(), db, "cached: a later getDB returns the same handle");
  assert.equal(openHandleCount(), 1, "cached: still one open handle");

  // Concurrent first calls share one open: a fresh schema.ts graph in its own database folder.
  await db.closeAsync();
  assert.equal(openHandleCount(), 0, "concurrent: the earlier handle is closed");
  const concurrentDirectory = path.join(directory, "concurrent");
  fs.mkdirSync(concurrentDirectory);
  configureSqlite({ directory: concurrentDirectory });
  const { getDB: getFreshDB } = await import("../db/schema.ts?concurrent");
  const [one, two] = await Promise.all([getFreshDB(), getFreshDB()]);
  assert.equal(one, two, "concurrent: two first callers share one handle");
  assert.equal(openHandleCount(), 1, "concurrent: one open for both callers");
  await one.closeAsync();
  assert.equal(openHandleCount(), 0, "concurrent: the handle is closed at the end");
} finally {
  cleanUp();
}

console.log("db-init-check: ok");
