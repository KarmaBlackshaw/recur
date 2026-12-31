import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// db/accounts.ts talks to SQLite through `getDB()` (outer connection) and `withWriteTransaction()` (a transaction
// on a connection of its own). Both are stubbed with a fake that logs every statement; the transaction's log is
// committed only when its task resolves, like the real thing.
const root = new URL("../", import.meta.url);
const stub = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const STUBS = {
  "@/db/schema": stub("export async function getDB() { return globalThis.__fake.outerDb; }"),
  "@/db/withWriteTransaction": stub(
    "export async function withWriteTransaction(db, task) { return globalThis.__fake.withWriteTransaction(db, task); }"
  ),
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier in STUBS) {
      return { url: STUBS[specifier], shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      return nextResolve(new URL(`${specifier.slice(2)}.ts`, root).href, context);
    }
    return nextResolve(specifier, context);
  },
});

const fake = {
  outer: [],
  committed: [],
  faultOn: null,
  reset(faultOn = null) {
    fake.outer = [];
    fake.committed = [];
    fake.faultOn = faultOn;
  },
  handle(log) {
    return {
      runAsync: async (sql, params = []) => {
        if (fake.faultOn && sql.includes(fake.faultOn)) {
          throw new Error("injected fault");
        }
        log.push({ sql, params });
        return { changes: 1 };
      },
      getFirstAsync: async (sql, params = []) => {
        log.push({ sql, params });
        return { max_order: 2, name: "Savings" };
      },
      getAllAsync: async (sql, params = []) => {
        log.push({ sql, params });
        return [];
      },
    };
  },
  async withWriteTransaction(_db, task) {
    const pending = [];
    await task(fake.handle(pending));
    fake.committed.push(...pending);
  },
};
fake.outerDb = fake.handle(fake.outer);
globalThis.__fake = fake;

// `reset` swaps the arrays, so the outer handle is rebuilt after each one.
function resetFake(faultOn) {
  fake.reset(faultOn);
  fake.outerDb = fake.handle(fake.outer);
}

const { canDeleteAccount } = await import("../utils/accounts/canDeleteAccount.ts");
const { insert, remove } = await import("../db/accounts.ts");
const { deepEqual, equal, ok, rejects } = assert;

const input = {
  name: "Savings", type: "debit", interestRate: 4, interestPeriod: "daily", taxRate: 20, creditLimit: null,
  statementDay: null, dueDay: null, color: null, icon: null, logoUri: null, bank: null, reminderDaysBefore: null,
};
const CREATED_AT = 11;
const isInsert = (table) => (q) => q.sql.includes(`INSERT INTO ${table}`);
const hasInsert = (log) => log.some((q) => q.sql.includes("INSERT"));

equal(canDeleteAccount("cash"), false);
equal(canDeleteAccount("x"), true);

// An opening balance writes the account and its "adjust" row in one transaction, nothing on the outer connection.
resetFake();
const opened = await insert(input, 1500);
equal(hasInsert(fake.outer), false, "outer connection must run no INSERT");
const accountInserts = fake.committed.filter(isInsert("accounts"));
const adjustInserts = fake.committed.filter(isInsert("account_transactions"));
equal(accountInserts.length, 1);
equal(adjustInserts.length, 1);
const [adjust] = adjustInserts;
equal(adjust.params[2], "adjust");
equal(adjust.params[3], 1500);
equal(adjust.params[8], "Opening balance");
equal(adjust.params[1], opened.account.id);
equal(adjust.params[CREATED_AT], accountInserts[0].params[CREATED_AT]);
ok(opened.openingTransaction !== null);
equal(opened.openingTransaction.id, adjust.params[0]);
equal(opened.openingTransaction.createdAt, opened.account.createdAt);
equal(opened.account.sortOrder, 3);

// No opening balance: the account row alone.
resetFake();
const bare = await insert(input, 0);
equal(fake.committed.filter(isInsert("accounts")).length, 1);
equal(fake.committed.filter(isInsert("account_transactions")).length, 0);
equal(bare.openingTransaction, null);
equal(hasInsert(fake.outer), false);

// The adjust write fails: neither row is committed.
resetFake("INSERT INTO account_transactions");
await rejects(insert(input, 1500), /injected fault/);
deepEqual(fake.committed, []);
equal(hasInsert(fake.outer), false);

// Cash can't be deleted, and the refusal touches no SQL.
resetFake();
await rejects(remove("cash"), { message: "Cash can't be deleted" });
deepEqual(fake.outer, []);
deepEqual(fake.committed, []);

// Any other account still goes, with its rows.
resetFake();
await remove("x");
equal(fake.committed.filter((q) => q.sql.includes("DELETE FROM accounts")).length, 1);
equal(fake.committed.filter((q) => q.sql.includes("DELETE FROM account_transactions")).length, 1);

console.log("account-writes-check: ok");
