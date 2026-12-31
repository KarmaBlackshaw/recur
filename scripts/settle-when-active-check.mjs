import assert from "node:assert/strict";

import { settleWhenActive } from "../utils/appState/settleWhenActive.ts";

const { equal, strictEqual, rejects } = assert;

function makeSource(initial, { subscribes = true } = {}) {
  const source = {
    state: initial,
    listeners: [],
    removeCount: 0,
    onChangeCalls: 0,
    currentState: () => source.state,
    onChange: (listener) => {
      source.onChangeCalls += 1;
      if (!subscribes) {
        return undefined;
      }
      source.listeners.push(listener);
      return {
        remove: () => {
          source.removeCount += 1;
          source.listeners = source.listeners.filter((l) => l !== listener);
        },
      };
    },
    emit: (next) => {
      source.state = next;
      for (const listener of [...source.listeners]) {
        listener(next);
      }
    },
  };
  return source;
}

// Resolves "pending" when the promise has not settled by the next macrotask, otherwise "settled".
async function status(promise) {
  const sentinel = new Promise((resolve) => setImmediate(() => resolve("pending")));
  const settled = (async () => {
    try {
      await promise;
    } catch {
      // a rejection still counts as settled
    }
    return "settled";
  })();
  return Promise.race([settled, sentinel]);
}

async function catchError(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected rejection");
}

// Already active: no wait, never subscribes.
{
  const source = makeSource("active");
  const promise = settleWhenActive(async () => 7, source);
  equal(await status(promise), "settled");
  equal(await promise, 7);
  equal(source.onChangeCalls, 0);
}

// background -> active
{
  const source = makeSource("background");
  const promise = settleWhenActive(async () => "doc", source);
  equal(await status(promise), "pending");
  source.emit("active");
  equal(await promise, "doc");
}

// inactive -> active
{
  const source = makeSource("inactive");
  const promise = settleWhenActive(async () => "img", source);
  equal(await status(promise), "pending");
  source.emit("active");
  equal(await promise, "img");
}

// background -> inactive -> active: the inactive emit does not settle it
{
  const source = makeSource("background");
  const promise = settleWhenActive(async () => 1, source);
  equal(await status(promise), "pending");
  source.emit("inactive");
  equal(await status(promise), "pending");
  equal(source.removeCount, 0);
  source.emit("active");
  equal(await promise, 1);
}

// Listener removed exactly once; a later active emit has no effect
{
  const source = makeSource("background");
  const promise = settleWhenActive(async () => 1, source);
  await status(promise);
  source.emit("active");
  await promise;
  equal(source.removeCount, 1);
  source.emit("background");
  source.emit("active");
  equal(source.removeCount, 1);
  equal(source.listeners.length, 0);
}

// Reject path from background: waits, then rethrows the same error object
{
  const error = new Error("picker failed");
  const source = makeSource("background");
  const promise = settleWhenActive(async () => {
    throw error;
  }, source);
  const caught = catchError(promise);
  equal(await status(caught), "pending");
  source.emit("active");
  strictEqual(await caught, error);
  equal(source.removeCount, 1);
}

// Reject path while already active: no wait
{
  const error = new Error("nope");
  const source = makeSource("active");
  const promise = settleWhenActive(async () => {
    throw error;
  }, source);
  await rejects(promise, (e) => e === error);
  equal(source.onChangeCalls, 0);
}

// null and "unknown" state: no wait
for (const state of [null, undefined, "unknown", "extension"]) {
  const source = makeSource(state);
  const promise = settleWhenActive(async () => "v", source);
  equal(await status(promise), "settled");
  equal(await promise, "v");
  equal(source.onChangeCalls, 0);
}

// No subscription available while in background: no wait
{
  const source = makeSource("background", { subscribes: false });
  const promise = settleWhenActive(async () => "v", source);
  equal(await status(promise), "settled");
  equal(await promise, "v");
  equal(source.onChangeCalls, 1);
}

// State is read after the task settles: starts active, flips to background before the task resolves
{
  const source = makeSource("active");
  let finish;
  const promise = settleWhenActive(
    () =>
      new Promise((resolve) => {
        finish = () => resolve("late");
      }),
    source,
  );
  source.state = "background";
  finish();
  equal(await status(promise), "pending");
  source.emit("active");
  equal(await promise, "late");
}

console.log("settle-when-active-check: all cases passed");
