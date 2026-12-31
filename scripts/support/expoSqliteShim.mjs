// Test support, NOT a check: never name this file `*-check.mjs` (that suffix means "a check `npm test` runs").
//
// Lets a node script run the repo's real `db/*` modules against a throwaway SQLite file by mapping the bare
// specifier `expo-sqlite` onto `node:sqlite` (Node >= 22.15 for `registerHooks`; run `node -v` before reading a
// load error as a regression).
//
// Use (a check file under scripts/):
//   import { installExpoSqliteShim } from "./support/expoSqliteShim.mjs";
//   const shim = await installExpoSqliteShim();
//   const { db } = await shim.freshDb();                         // empty DB + the real getDB() migration
//   const { addLoan } = await import("@/db/loans");              // import db modules AFTER freshDb(), via "@/"
//   ...
//   await shim.cleanup();                                        // closes connections, removes every temp dir
//
// What the hooks do
// - `@/x` resolves to `<repo>/x.ts` (same header as scripts/split-transfer-check.mjs).
// - `expo-sqlite` resolves to THIS file, which exports `openDatabaseAsync` over `node:sqlite`.
//
// Isolation: `db/schema.ts` caches its connection in a module singleton. Every `@/db/*` URL gets a `?run=<n>`
// query, and `freshDb()` bumps `n` and points the shim at a new temp dir, so each call re-evaluates the whole
// `db/*` module graph with an empty singleton and a new file. Scenario isolation therefore needs db modules
// imported through `@/db/...` after the `freshDb()` they belong to; a module imported earlier keeps talking to the
// earlier DB. Call `freshDb()` sequentially, never concurrently.
//
// Connections are synchronous (`DatabaseSync`): two live connections to one WAL file (getDB() + the one
// `withWriteTransaction` opens) work, but a connection waiting on another's lock would block the event loop, so
// scenarios must not interleave writers.
import { DatabaseSync } from "node:sqlite";
import { registerHooks } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = new URL("../../", import.meta.url);

let installed = false;
let run = 0;
let currentDir = null;
const tempDirs = new Set();
const openConnections = new Set();

// expo-sqlite takes params as an array or as variadic arguments; node:sqlite rejects `undefined` and booleans.
function toBindings(params) {
  const list = params.length === 1 && Array.isArray(params[0]) ? params[0] : params;
  return list.map((value) => {
    if (value === undefined) {
      return null;
    }
    if (typeof value === "boolean") {
      return value ? 1 : 0;
    }
    return value;
  });
}

// node:sqlite rows have a null prototype, which fails deepStrictEqual against object literals.
function plain(row) {
  return row === undefined ? null : { ...row };
}

class ShimDatabase {
  constructor(databasePath, options, native) {
    this.databasePath = databasePath;
    this.options = options;
    this.native = native;
  }

  async execAsync(sql) {
    this.native.exec(sql);
  }

  async runAsync(sql, ...params) {
    const { changes, lastInsertRowid } = this.native.prepare(sql).run(...toBindings(params));
    return { changes: Number(changes), lastInsertRowId: Number(lastInsertRowid) };
  }

  async getAllAsync(sql, ...params) {
    return this.native.prepare(sql).all(...toBindings(params)).map(plain);
  }

  async getFirstAsync(sql, ...params) {
    return plain(this.native.prepare(sql).get(...toBindings(params)));
  }

  async withTransactionAsync(task) {
    this.native.exec("BEGIN");
    try {
      await task();
    } catch (error) {
      this.native.exec("ROLLBACK");
      throw error;
    }
    this.native.exec("COMMIT");
  }

  async closeAsync() {
    if (openConnections.delete(this)) {
      this.native.close();
    }
  }
}

// expo-sqlite's `openDatabaseAsync(name, options, directory)`; with no directory the current freshDb() dir is used.
export async function openDatabaseAsync(name, options = {}, directory = currentDir) {
  if (directory === null) {
    throw new Error("expoSqliteShim: call freshDb() before opening a database");
  }
  const databasePath = join(directory, name);
  // A new expo-sqlite connection starts with foreign keys off; node:sqlite defaults them on, so mirror expo.
  const native = new DatabaseSync(databasePath, { enableForeignKeyConstraints: false });
  const database = new ShimDatabase(databasePath, options, native);
  openConnections.add(database);
  return database;
}

export async function installExpoSqliteShim() {
  if (installed) {
    throw new Error("expoSqliteShim: already installed in this process");
  }
  installed = true;
  const self = import.meta.url;
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "expo-sqlite") {
        return { url: self, shortCircuit: true };
      }
      if (specifier.startsWith("@/")) {
        const suffix = specifier.startsWith("@/db/") ? `?run=${run}` : "";
        return nextResolve(new URL(`${specifier.slice(2)}.ts${suffix}`, root).href, context);
      }
      return nextResolve(specifier, context);
    },
  });

  return {
    async freshDb() {
      run += 1;
      currentDir = await mkdtemp(join(tmpdir(), "recur-shim-"));
      tempDirs.add(currentDir);
      const { getDB } = await import("@/db/schema");
      return { db: await getDB(), dir: currentDir };
    },
    async cleanup() {
      for (const database of [...openConnections]) {
        await database.closeAsync();
      }
      for (const dir of tempDirs) {
        await rm(dir, { recursive: true, force: true });
      }
      tempDirs.clear();
      currentDir = null;
    },
  };
}
