import assert from "node:assert/strict";

// The util imports nothing, so it loads with no hooks.
const { NO_SHEET_TRANSFER_IN, sheetTransferInAfter } = await import("../utils/expenses/sheetTransferIn.ts");

const NONE = { pay: null, confirm: null };
const step = (state, event) => sheetTransferInAfter(state, event);

// The empty state is the documented literal.
assert.deepEqual(NO_SHEET_TRANSFER_IN, NONE);

// start(confirm, "C") keeps only the Confirm id; a closed PaySheet then has nothing to forget it with.
{
  const { next, forget } = step(NO_SHEET_TRANSFER_IN, { type: "start", sheet: "confirm", id: "C" });
  assert.deepEqual(next, { pay: null, confirm: "C" });
  assert.deepEqual(forget, []);
  assert.equal(next.pay, null);
  const dismissed = step(next, { type: "payDismissed" });
  assert.equal(dismissed.next, next, "a closed PaySheet leaves the Confirm receipt alone");
  assert.deepEqual(dismissed.forget, []);
}

// start(pay, "D") replaces the Confirm id.
{
  const { next, forget } = step({ pay: null, confirm: "B" }, { type: "start", sheet: "pay", id: "D" });
  assert.deepEqual(next, { pay: "D", confirm: null });
  assert.deepEqual(forget, []);
}

// A stale askSettled("B") after start(C) keeps C (same reference) but still forgets B.
{
  const state = { pay: null, confirm: "C" };
  const { next, forget } = step(state, { type: "askSettled", captured: "B" });
  assert.equal(next, state);
  assert.deepEqual(forget, ["B"]);
}

// askSettled for the id still held clears it.
{
  const { next, forget } = step({ pay: null, confirm: "B" }, { type: "askSettled", captured: "B" });
  assert.deepEqual(next, NONE);
  assert.deepEqual(forget, ["B"]);
}

// askSettled(null) changes and forgets nothing, from any state.
for (const state of [NONE, { pay: "A", confirm: null }, { pay: null, confirm: "B" }, { pay: "A", confirm: "B" }]) {
  const { next, forget } = step(state, { type: "askSettled", captured: null });
  assert.equal(next, state);
  assert.deepEqual(forget, []);
}

// payDismissed forgets the Pay id only.
{
  const { next, forget } = step({ pay: "A", confirm: null }, { type: "payDismissed" });
  assert.deepEqual(next, NONE);
  assert.deepEqual(forget, ["A"]);
}
{
  const { next, forget } = step({ pay: null, confirm: "B" }, { type: "payDismissed" });
  assert.deepEqual(next, { pay: null, confirm: "B" });
  assert.deepEqual(forget, []);
}
{
  const { next, forget } = step({ pay: "A", confirm: "B" }, { type: "payDismissed" });
  assert.deepEqual(next, { pay: null, confirm: "B" });
  assert.deepEqual(forget, ["A"]);
}

// drop and present clear both and forget every set id, pay first.
for (const type of ["drop", "present"]) {
  const both = step({ pay: "A", confirm: "B" }, { type });
  assert.deepEqual(both.next, NO_SHEET_TRANSFER_IN, `${type} both`);
  assert.deepEqual(both.forget, ["A", "B"], `${type} both forget`);
  const confirmOnly = step({ pay: null, confirm: "B" }, { type });
  assert.deepEqual(confirmOnly.next, NONE, `${type} confirm only`);
  assert.deepEqual(confirmOnly.forget, ["B"], `${type} confirm only forget`);
  const payOnly = step({ pay: "A", confirm: null }, { type });
  assert.deepEqual(payOnly.next, NONE, `${type} pay only`);
  assert.deepEqual(payOnly.forget, ["A"], `${type} pay only forget`);
  const empty = step(NO_SHEET_TRANSFER_IN, { type });
  assert.deepEqual(empty.next, NONE, `${type} empty`);
  assert.deepEqual(empty.forget, [], `${type} empty forget`);
}

// An update that changes a field returns a new object; the input is never mutated.
{
  const state = Object.freeze({ pay: "A", confirm: "B" });
  const { next } = step(state, { type: "payDismissed" });
  assert.notEqual(next, state);
  assert.deepEqual(state, { pay: "A", confirm: "B" });
}

// Sweep: 300 seeded events against a separately written reference model.
const model = (state, event) => {
  const { pay, confirm } = state;
  switch (event.type) {
    case "start":
      return event.sheet === "pay"
        ? { state: { pay: event.id, confirm: null }, forget: [] }
        : { state: { pay: null, confirm: event.id }, forget: [] };
    case "payDismissed":
      return { state: { pay: null, confirm }, forget: pay === null ? [] : [pay] };
    case "askSettled":
      return {
        state: confirm === event.captured ? { pay, confirm: null } : { pay, confirm },
        forget: event.captured === null ? [] : [event.captured],
      };
    default:
      return { state: { pay: null, confirm: null }, forget: [pay, confirm].filter((id) => id !== null) };
  }
};

let seed = 12345;
const rand = (n) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return Math.floor((seed / 2 ** 32) * n);
};
const ids = ["a", "b", "c", null];
const types = ["start", "payDismissed", "askSettled", "drop", "present"];
const makeEvent = () => {
  const type = types[rand(types.length)];
  if (type === "start") {
    return { type, sheet: rand(2) === 0 ? "pay" : "confirm", id: ["a", "b", "c"][rand(3)] };
  }
  if (type === "askSettled") {
    return { type, captured: ids[rand(ids.length)] };
  }
  return { type };
};

let state = NONE;
let modelState = NONE;
const seen = new Set();
for (let i = 0; i < 300; i += 1) {
  const event = makeEvent();
  seen.add(event.type);
  const expected = model(modelState, event);
  const actual = step(state, event);
  const label = `#${i} ${JSON.stringify(event)} from ${JSON.stringify(state)}`;
  assert.deepEqual(actual.next, expected.state, label);
  assert.deepEqual(actual.forget, expected.forget, label);
  if (event.type === "start") {
    assert.ok(actual.next.pay === null || actual.next.confirm === null, `${label} left both ids set`);
  }
  if (JSON.stringify(expected.state) === JSON.stringify(state)) {
    assert.equal(actual.next, state, `${label} must keep the same reference`);
  }
  state = actual.next;
  modelState = expected.state;
}
assert.equal(seen.size, types.length, "the sweep must hit every event type");

// N1: the Confirm sheet round trip with a repeated same-ask press. TransferInContext.start reuses a pending id for the
// same ask (requestIdFor), so PayFlowContext.transferInFromPayConfirm drops the sheet ids (forgetting the pending one)
// before it starts; otherwise the askSettled that captured the reused id wipes the new /transfer's request.
{
  const { requestKey, requestIdFor, startRequest, forgetRequest, completeRequest, receiptOf } = await import(
    "../utils/accounts/transferInRequest.ts"
  );
  let sheet = NO_SHEET_TRANSFER_IN;
  let request = null;
  const apply = (event) => {
    const { next, forget } = step(sheet, event);
    sheet = next;
    forget.forEach((id) => {
      request = forgetRequest(request, id);
    });
  };
  // TransferInContext.start, with the fresh id given.
  const start = (key, freshId) => {
    const id = requestIdFor(request, key, freshId);
    if (request?.id !== id) {
      request = startRequest(id, key);
    }
    return id;
  };
  // PayFlowContext.transferInFromPayConfirm: drop, then start, then record the id for the Confirm sheet.
  const pressConfirm = (key, freshId) => {
    apply({ type: "drop" });
    const id = start(key, freshId);
    apply({ type: "start", sheet: "confirm", id });
    return id;
  };
  const key = requestKey("checking", 500, "savings");

  const firstCaptured = sheet.confirm;
  const first = pressConfirm(key, "X");
  apply({ type: "askSettled", captured: firstCaptured });
  assert.equal(first, "X");
  assert.equal(sheet.confirm, "X", "the first ask settling with null keeps X");
  assert.equal(request?.id, "X");

  // Back with no save: restorePayConfirm -> askToPay captures X before its await.
  const restoredCaptured = sheet.confirm;
  const second = pressConfirm(key, "Y");
  assert.notEqual(second, first, "a second same-ask press from the sheet mints a fresh id");
  apply({ type: "askSettled", captured: restoredCaptured });
  assert.equal(sheet.confirm, second, "the restored ask settling keeps the new id");
  assert.equal(request?.id, second, "the new /transfer's request survives the restored ask settling");

  const done = { fromAccountId: "savings", toAccountId: "checking", amount: 500 };
  request = completeRequest(request, second, done);
  assert.deepEqual(receiptOf(request, sheet.confirm), done, "the saved Transfer in shows its receipt on the sheet");
}

// The modelled press order is the real one: transferInFromPayConfirm drops before it starts.
{
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../context/PayFlowContext.tsx", import.meta.url), "utf8");
  const body = source.match(/function transferInFromPayConfirm\([^)]*\): void \{([\s\S]*?)\n  \}/)?.[1];
  assert.ok(body, "transferInFromPayConfirm not found in PayFlowContext.tsx");
  const dropAt = body.indexOf('applySheetEvent({ type: "drop" })');
  const startAt = body.indexOf("transferInCtx.start(");
  assert.ok(dropAt !== -1 && startAt !== -1 && dropAt < startAt, "transferInFromPayConfirm must drop before start");
}

console.log("sheet-transfer-in-check: all rows pass");
