import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(tmpdir(), `recur-fs-${process.pid}`);

export const documentDirectory = `${root}/documents/`;
export const cacheDirectory = `${root}/cache/`;
export const EncodingType = { Base64: "base64", UTF8: "utf8" };

// The in-memory file system, and every path ever written (deleteAsync never trims `writes`).
export const files = new Map();
export const writes = [];

export async function readAsStringAsync(path) {
  if (!files.has(path)) {
    throw new Error(`File not found: ${path}`);
  }
  return files.get(path);
}

export async function writeAsStringAsync(path, data) {
  writes.push(path);
  files.set(path, data);
}

let pendingDeleteFailure = null;

// The next deleteAsync throws this error once, then the fault clears.
export function failNextDelete(error) {
  pendingDeleteFailure = error;
}

export async function readDirectoryAsync(directory) {
  const names = new Set();
  for (const path of files.keys()) {
    if (path.startsWith(directory)) {
      names.add(path.slice(directory.length).split("/")[0]);
    }
  }
  return [...names];
}

export async function deleteAsync(path, options) {
  if (pendingDeleteFailure !== null) {
    const error = pendingDeleteFailure;
    pendingDeleteFailure = null;
    throw error;
  }
  if (!files.has(path) && !options?.idempotent) {
    throw new Error(`File not found: ${path}`);
  }
  files.delete(path);
}

export async function makeDirectoryAsync() {}
