import assert from "node:assert/strict";
import "./shims/register.mjs";
import fs from "node:fs";
import path from "node:path";

const scratchRoot = path.join(import.meta.dirname, "..", ".scratch");
fs.mkdirSync(scratchRoot, { recursive: true });
const directory = fs.mkdtempSync(path.join(scratchRoot, "backup-export-cleanup-check-"));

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

const { configureSqlite } = await import("./shims/expo-sqlite.mjs");
const { files, writes, cacheDirectory, failNextDelete } = await import("./shims/expo-file-system.mjs");
configureSqlite({ directory });

let failures = 0;
async function group(name, body) {
  try {
    await body();
    console.log(`PASS ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${name}\n${String(error.message).replace(/^/gm, "    ")}`);
  }
}

const sorted = (values) => [...values].sort();
const todaySlug = () => new Date().toISOString().slice(0, 10);

function seedCache(names) {
  for (const filePath of [...files.keys()]) {
    if (filePath.startsWith(cacheDirectory)) {
      files.delete(filePath);
    }
  }
  for (const name of names) {
    files.set(`${cacheDirectory}${name}`, `old ${name}`);
  }
}

const cachedNames = () =>
  sorted([...files.keys()].filter((filePath) => filePath.startsWith(cacheDirectory)).map((filePath) => filePath.slice(cacheDirectory.length)));

await group("isBackupExportFile: only recur-backup-*.json directly in the cache", async () => {
  const { isBackupExportFile } = await import("../utils/backup/isBackupExportFile.ts");
  const accepted = ["recur-backup-2026-12-30.json", "recur-backup-.json"];
  const rejected = [
    "a/recur-backup-x.json",
    "recur-backup-x.json/y",
    "recur-backup-x/y.json",
    "Recur-backup-x.json",
    "RECUR-BACKUP-x.JSON",
    "recur-backup-x.txt",
    "recur-backupx",
    "recur-backup-x.json.bak",
    "backup-x.json",
    "recur-spreadsheet-2026.csv",
    "recur-spreadsheet-x.json",
    "",
  ];
  for (const name of accepted) {
    assert.equal(isBackupExportFile(name), true, `${name} is a backup export`);
  }
  for (const name of rejected) {
    assert.equal(isBackupExportFile(name), false, `${JSON.stringify(name)} is not a backup export`);
  }
});

await group("replaceCachedFile: removes only matches, then writes, and returns the full uri", async () => {
  const { replaceCachedFile } = await import("../utils/cache/replaceCachedFile.ts");
  const cache = "file:///cache/";
  const held = new Map(["a.tmp", "b.tmp", "keep.txt", "Sub"].map((name) => [name, `old ${name}`]));
  const calls = [];
  const fakeFs = {
    directory: cache,
    list: async (listed) => {
      assert.equal(listed, cache);
      calls.push("list");
      return [...held.keys()];
    },
    remove: async (uri) => {
      assert.ok(uri.startsWith(cache), "remove takes a full URI");
      calls.push(`remove ${uri.slice(cache.length)}`);
      held.delete(uri.slice(cache.length));
    },
    write: async (uri, contents) => {
      calls.push(`write ${uri.slice(cache.length)}`);
      held.set(uri.slice(cache.length), contents);
    },
  };
  const uri = await replaceCachedFile(fakeFs, (name) => name.endsWith(".tmp"), "c.tmp", "new");
  assert.equal(uri, `${cache}c.tmp`);
  assert.deepEqual(calls, ["list", "remove a.tmp", "remove b.tmp", "write c.tmp"]);
  assert.deepEqual(sorted(held.keys()), ["Sub", "c.tmp", "keep.txt"]);
  assert.equal(held.get("c.tmp"), "new");
  assert.equal(held.get("keep.txt"), "old keep.txt");
});

await group("replaceCachedFile: a failing remove rejects and nothing is written", async () => {
  const { replaceCachedFile } = await import("../utils/cache/replaceCachedFile.ts");
  const failure = new Error("disk said no");
  let wrote = false;
  const fakeFs = {
    directory: "file:///cache/",
    list: async () => ["a.tmp"],
    remove: async () => {
      throw failure;
    },
    write: async () => {
      wrote = true;
    },
  };
  await assert.rejects(replaceCachedFile(fakeFs, () => true, "b.tmp", "new"), (error) => error === failure);
  assert.equal(wrote, false, "write never ran");
});

await group("exportBackup: earlier backups go, everything else in the cache stays", async () => {
  const { getDB } = await import("../db/schema.ts");
  await getDB();
  const { exportBackup } = await import("../utils/backup.ts");
  const { parseBackup } = await import("../utils/backup/parseBackup.ts");
  const { getPreference, setPreference } = await import("../db/preferences.ts");
  const { PREF_LAST_BACKUP_AT } = await import("../constants/preferences.ts");
  const today = `recur-backup-${todaySlug()}.json`;
  const others = ["recur-backup-notes.txt", "other.json", "recur-spreadsheet-2026-03.csv", "ImagePicker/x.jpg", "DocumentPicker/y.json"];
  seedCache(["recur-backup-2026-12-30.json", today, ...others]);
  const previousBackupAt = "2026-01-01T00:00:00.000Z";
  await setPreference(PREF_LAST_BACKUP_AT, previousBackupAt);
  const writesBefore = writes.length;

  await exportBackup();

  const lastBackupAt = await getPreference(PREF_LAST_BACKUP_AT);
  assert.notEqual(lastBackupAt, previousBackupAt, "the last-backup time moved");
  assert.equal(new Date(lastBackupAt).toISOString(), lastBackupAt, "the last-backup time is an ISO string");
  const wrote = writes.slice(writesBefore);
  assert.deepEqual(wrote, [`${cacheDirectory}${today}`], "one file written, today's");
  assert.deepEqual(cachedNames(), sorted([today, ...others]), "one backup left, the unrelated files kept");
  const text = files.get(`${cacheDirectory}${today}`);
  assert.notEqual(text, `old ${today}`, "today's file holds the new export");
  assert.doesNotThrow(() => parseBackup(text), "the new file parses");
  for (const name of others) {
    assert.equal(files.get(`${cacheDirectory}${name}`), `old ${name}`, `${name} is untouched`);
  }
});

await group("exportBackup: a failing delete rejects, writes nothing and leaves records and the last-backup time", async () => {
  const { getDB } = await import("../db/schema.ts");
  const db = await getDB();
  const { exportBackup } = await import("../utils/backup.ts");
  const { insertWithId, getAll: getAllExpenses } = await import("../db/expenses.ts");
  const { getAll: getAllAccounts } = await import("../db/accounts.ts");
  const { getAll: getAllTransactions } = await import("../db/accountTransactions.ts");
  const { getPreference, setPreference } = await import("../db/preferences.ts");
  const { PREF_LAST_BACKUP_AT } = await import("../constants/preferences.ts");
  await insertWithId({
    id: "cleanup-e",
    name: "Internet",
    category: "Bills",
    amount: 1699,
    dueDay: 15,
    recurrence: "monthly",
    status: "unpaid",
    isVariable: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    reminderDaysBefore: null,
    paidDate: null,
    startYear: 2026,
    startMonth: 0,
    endYear: null,
    endMonth: null,
    accountId: null,
  });
  const lastBackupAt = "2026-01-01T00:00:00.000Z";
  await setPreference(PREF_LAST_BACKUP_AT, lastBackupAt);
  const dumpRecords = async () => ({
    expenses: await getAllExpenses(),
    accounts: await getAllAccounts(),
    transactions: await getAllTransactions(),
    months: await db.getAllAsync("SELECT * FROM expense_months ORDER BY rowid"),
  });
  const recordsBefore = await dumpRecords();
  assert.equal(recordsBefore.expenses.length, 1, "the seeded expense is there");

  const older = "recur-backup-2026-12-30.json";
  const today = `recur-backup-${todaySlug()}.json`;
  seedCache([older, "other.json"]);
  const namesBefore = cachedNames();
  const writesBefore = writes.length;
  const failure = new Error("Injected delete failure");
  failNextDelete(failure);

  await assert.rejects(exportBackup(), (error) => error === failure);

  assert.equal(writes.length, writesBefore, "no file was written");
  assert.deepEqual(cachedNames(), namesBefore, "the cache is as it was");
  assert.equal(files.get(`${cacheDirectory}${older}`), `old ${older}`, "the older backup is still there");
  assert.equal(files.has(`${cacheDirectory}${today}`), false, "no new backup");
  assert.equal(await getPreference(PREF_LAST_BACKUP_AT), lastBackupAt, "the last-backup time is unchanged");
  assert.deepEqual(await dumpRecords(), recordsBefore, "no record changed");
});

cleanUp();
if (failures > 0) {
  console.error(`backup-export-cleanup-check: ${failures} group(s) failed`);
  process.exit(1);
}
