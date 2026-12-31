// Stands in for `expo-sqlite` when a check runs the app's db/ modules under Node. Each open is a new connection to a
// file in one temp directory, so the second connection `withWriteTransaction` opens sees the same database.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const directory = mkdtempSync(join(tmpdir(), "recur-sqlite-"));
process.on("exit", () => {
  rmSync(directory, { recursive: true, force: true });
});

const bindArgs = (params) => (params.length === 1 && Array.isArray(params[0]) ? params[0] : params);
// node:sqlite rows have a null prototype; expo-sqlite's are plain objects.
const plainRow = (row) => ({ ...row });

class ShimDatabase {
  #db;

  constructor(databasePath, options) {
    this.databasePath = databasePath;
    this.options = options;
    this.#db = new DatabaseSync(databasePath);
    this.#db.exec("PRAGMA busy_timeout = 5000;");
  }

  async execAsync(source) {
    this.#db.exec(source);
  }

  async runAsync(source, ...params) {
    const result = this.#db.prepare(source).run(...bindArgs(params));
    return { changes: Number(result.changes), lastInsertRowId: Number(result.lastInsertRowid) };
  }

  async getAllAsync(source, ...params) {
    return this.#db.prepare(source).all(...bindArgs(params)).map(plainRow);
  }

  async getFirstAsync(source, ...params) {
    const row = this.#db.prepare(source).get(...bindArgs(params));
    return row == null ? null : plainRow(row);
  }

  async withTransactionAsync(task) {
    this.#db.exec("BEGIN");
    try {
      await task();
      this.#db.exec("COMMIT");
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }

  async closeAsync() {
    this.#db.close();
  }
}

export async function openDatabaseAsync(databaseName, options = {}, databaseDirectory = directory) {
  return new ShimDatabase(join(databaseDirectory, databaseName), options);
}
