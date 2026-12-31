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

export async function deleteAsync(path, options) {
  if (!files.has(path) && !options?.idempotent) {
    throw new Error(`File not found: ${path}`);
  }
  files.delete(path);
}

export async function makeDirectoryAsync() {}
