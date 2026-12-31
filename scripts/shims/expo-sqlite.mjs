import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";

let configuredDirectory = null;
let pendingFailure = null;
let failCloseOnce = false;
let openHandles = 0;

export function configureSqlite({ directory }) {
  configuredDirectory = directory;
}

// The next exec/run/get whose SQL matches throws once, then the fault clears.
export function failNext(pattern) {
  pendingFailure = pattern;
}

// The next closeAsync closes the handle for real, then throws once.
export function failNextClose() {
  failCloseOnce = true;
}

export function openHandleCount() {
  return openHandles;
}

function throwIfFailing(sql) {
  if (pendingFailure !== null && sql.search(pendingFailure) !== -1) {
    pendingFailure = null;
    throw new Error(`Injected SQLite failure on: ${sql}`);
  }
}

function toBinds(params) {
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

function plainRow(row) {
  return row === undefined ? null : { ...row };
}

export async function openDatabaseAsync(name, options, directory) {
  const folder = directory ?? configuredDirectory;
  if (folder === null) {
    throw new Error("configureSqlite({ directory }) must run before openDatabaseAsync");
  }
  const databasePath = join(folder, name);
  const native = new DatabaseSync(databasePath);
  openHandles += 1;
  let closed = false;

  return {
    databasePath,
    options: options ?? {},
    async execAsync(sql) {
      throwIfFailing(sql);
      native.exec(sql);
    },
    async runAsync(sql, ...params) {
      throwIfFailing(sql);
      const result = native.prepare(sql).run(...toBinds(params));
      return { changes: Number(result.changes), lastInsertRowId: Number(result.lastInsertRowid) };
    },
    async getAllAsync(sql, ...params) {
      throwIfFailing(sql);
      return native.prepare(sql).all(...toBinds(params)).map(plainRow);
    },
    async getFirstAsync(sql, ...params) {
      throwIfFailing(sql);
      return plainRow(native.prepare(sql).get(...toBinds(params)));
    },
    async withTransactionAsync(task) {
      native.exec("BEGIN");
      try {
        await task();
      } catch (error) {
        native.exec("ROLLBACK");
        throw error;
      }
      native.exec("COMMIT");
    },
    async closeAsync() {
      if (!closed) {
        closed = true;
        native.close();
        openHandles -= 1;
      }
      if (failCloseOnce) {
        failCloseOnce = false;
        throw new Error("Injected SQLite close failure");
      }
    },
  };
}
