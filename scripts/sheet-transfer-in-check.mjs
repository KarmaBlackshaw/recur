import assert from "node:assert/strict";

// The util imports nothing, so it loads with no hooks.
const { NO_SHEET_TRANSFER_IN, sheetTransferInAfter } = await import("../utils/expenses/sheetTransferIn.ts");

const NONE = { pay: null, confirm: null, cardBill: null };
const step = (state, event) => sheetTransferInAfter(state, event);

// The empty state is the documented literal.
assert.deepEqual(NO_SHEET_TRANSFER_IN, NONE);

// start(confirm, "C") keeps only the Confirm id; a closed PaySheet then has nothing to forget it with.
{
  const { next, forget } = step(NO_SHEET_TRANSFER_IN, { type: "start", sheet: "confirm", id: "C" });
  assert.deepEqual(next, { pay: null, confirm: "C", cardBill: null });
  assert.deepEqual(forget, []);
  assert.equal(next.pay, null);
  const dismissed = step(next, { type: "dismissed", sheet: "pay" });
  assert.equal(dismissed.next, next, "a closed PaySheet leaves the Confirm receipt alone");
  assert.deepEqual(dismissed.forget, []);
}

// start(pay, "D") replaces the Confirm id.
{
  const { next, forget } = step({ pay: null, confirm: "B", cardBill: null }, { type: "start", sheet: "pay", id: "D" });
  assert.deepEqual(next, { pay: "D", confirm: null, cardBill: null });
  assert.deepEqual(forget, []);
}

// start(cardBill, "K") keeps only the card id and forgets nothing.
{
  const { next, forget } = step({ pay: "A", confirm: "B", cardBill: null }, { type: "start", sheet: "cardBill", id: "K" });
  assert.deepEqual(next, { pay: null, confirm: null, cardBill: "K" });
  assert.deepEqual(forget, []);
}

// start(pay) and start(confirm) null the card slot.
{
  const fromCard = { pay: null, confirm: null, cardBill: "K" };
  const pay = step(fromCard, { type: "start", sheet: "pay", id: "D" });
  assert.deepEqual(pay.next, { pay: "D", confirm: null, cardBill: null });
  assert.deepEqual(pay.forget, []);
  const confirm = step(fromCard, { type: "start", sheet: "confirm", id: "C" });
  assert.deepEqual(confirm.next, { pay: null, confirm: "C", cardBill: null });
  assert.deepEqual(confirm.forget, []);
}

// A stale askSettled("B") after start(C) keeps C (same reference) but still forgets B.
{
  const state = { pay: null, confirm: "C", cardBill: null };
  const { next, forget } = step(state, { type: "askSettled", captured: "B" });
  assert.equal(next, state);
  assert.deepEqual(forget, ["B"]);
}

// askSettled for the id still held clears it.
{
  const { next, forget } = step({ pay: null, confirm: "B", cardBill: null }, { type: "askSettled", captured: "B" });
  assert.deepEqual(next, NONE);
  assert.deepEqual(forget, ["B"]);
}

// askSettled keeps the pay and card slots when it clears the confirm slot.
{
  const { next, forget } = step({ pay: "A", confirm: "B", cardBill: "K" }, { type: "askSettled", captured: "B" });
  assert.deepEqual(next, { pay: "A", confirm: null, cardBill: "K" });
  assert.deepEqual(forget, ["B"]);
}

// askSettled(null) changes and forgets nothing, from any state.
for (const state of [
  NONE,
  { pay: "A", confirm: null, cardBill: null },
  { pay: null, confirm: "B", cardBill: null },
  { pay: null, confirm: null, cardBill: "K" },
  { pay: "A", confirm: "B", cardBill: "K" },
]) {
  const { next, forget } = step(state, { type: "askSettled", captured: null });
  assert.equal(next, state);
  assert.deepEqual(forget, []);
}

// dismissed(pay) forgets the Pay id only.
{
  const { next, forget } = step({ pay: "A", confirm: null, cardBill: null }, { type: "dismissed", sheet: "pay" });
  assert.deepEqual(next, NONE);
  assert.deepEqual(forget, ["A"]);
}
{
  const { next, forget } = step({ pay: null, confirm: "B", cardBill: null }, { type: "dismissed", sheet: "pay" });
  assert.deepEqual(next, { pay: null, confirm: "B", cardBill: null });
  assert.deepEqual(forget, []);
}
{
  const { next, forget } = step({ pay: "A", confirm: "B", cardBill: null }, { type: "dismissed", sheet: "pay" });
  assert.deepEqual(next, { pay: null, confirm: "B", cardBill: null });
  assert.deepEqual(forget, ["A"]);
}
// dismissed(pay) leaves the card slot.
{
  const { next, forget } = step({ pay: "A", confirm: null, cardBill: "K" }, { type: "dismissed", sheet: "pay" });
  assert.deepEqual(next, { pay: null, confirm: null, cardBill: "K" });
  assert.deepEqual(forget, ["A"]);
}

// dismissed(cardBill) forgets the card id only; the same reference when the card slot is already null.
{
  const { next, forget } = step({ pay: "A", confirm: "B", cardBill: "K" }, { type: "dismissed", sheet: "cardBill" });
  assert.deepEqual(next, { pay: "A", confirm: "B", cardBill: null });
  assert.deepEqual(forget, ["K"]);
}
{
  const state = { pay: "A", confirm: "B", cardBill: null };
  const { next, forget } = step(state, { type: "dismissed", sheet: "cardBill" });
  assert.equal(next, state);
  assert.deepEqual(forget, []);
}

// drop and present clear every slot and forget every set id, in the order pay, confirm, cardBill.
for (const type of ["drop", "present"]) {
  const all = step({ pay: "A", confirm: "B", cardBill: "K" }, { type });
  assert.deepEqual(all.next, NO_SHEET_TRANSFER_IN, `${type} all`);
  assert.deepEqual(all.forget, ["A", "B", "K"], `${type} all forget`);
  const both = step({ pay: "A", confirm: "B", cardBill: null }, { type });
  assert.deepEqual(both.next, NONE, `${type} both`);
  assert.deepEqual(both.forget, ["A", "B"], `${type} both forget`);
  const confirmOnly = step({ pay: null, confirm: "B", cardBill: null }, { type });
  assert.deepEqual(confirmOnly.next, NONE, `${type} confirm only`);
  assert.deepEqual(confirmOnly.forget, ["B"], `${type} confirm only forget`);
  const payOnly = step({ pay: "A", confirm: null, cardBill: null }, { type });
  assert.deepEqual(payOnly.next, NONE, `${type} pay only`);
  assert.deepEqual(payOnly.forget, ["A"], `${type} pay only forget`);
  const cardOnly = step({ pay: null, confirm: null, cardBill: "K" }, { type });
  assert.deepEqual(cardOnly.next, NONE, `${type} card only`);
  assert.deepEqual(cardOnly.forget, ["K"], `${type} card only forget`);
  const empty = step(NO_SHEET_TRANSFER_IN, { type });
  assert.deepEqual(empty.next, NONE, `${type} empty`);
  assert.deepEqual(empty.forget, [], `${type} empty forget`);
}

// An update that changes a field returns a new object; the input is never mutated.
{
  const state = Object.freeze({ pay: "A", confirm: "B", cardBill: "K" });
  const { next } = step(state, { type: "dismissed", sheet: "pay" });
  assert.notEqual(next, state);
  assert.deepEqual(state, { pay: "A", confirm: "B", cardBill: "K" });
}

// Sweep: 300 seeded events against a separately written reference model (explicit literals, no shared helpers).
const model = (state, event) => {
  const { pay, confirm, cardBill } = state;
  switch (event.type) {
    case "start":
      if (event.sheet === "pay") {
        return { state: { pay: event.id, confirm: null, cardBill: null }, forget: [] };
      }
      if (event.sheet === "confirm") {
        return { state: { pay: null, confirm: event.id, cardBill: null }, forget: [] };
      }
      return { state: { pay: null, confirm: null, cardBill: event.id }, forget: [] };
    case "dismissed":
      if (event.sheet === "pay") {
        return { state: { pay: null, confirm, cardBill }, forget: pay === null ? [] : [pay] };
      }
      return { state: { pay, confirm, cardBill: null }, forget: cardBill === null ? [] : [cardBill] };
    case "askSettled":
      return {
        state: confirm === event.captured ? { pay, confirm: null, cardBill } : { pay, confirm, cardBill },
        forget: event.captured === null ? [] : [event.captured],
      };
    default:
      return {
        state: { pay: null, confirm: null, cardBill: null },
        forget: [pay, confirm, cardBill].filter((id) => id !== null),
      };
  }
};

let seed = 12345;
const rand = (n) => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return Math.floor((seed / 2 ** 32) * n);
};
const ids = ["a", "b", "c", null];
const types = ["start", "dismissed", "askSettled", "drop", "present"];
const sheets = ["pay", "confirm", "cardBill"];
const formSheets = ["pay", "cardBill"];
const makeEvent = () => {
  const type = types[rand(types.length)];
  if (type === "start") {
    return { type, sheet: sheets[rand(sheets.length)], id: ["a", "b", "c"][rand(3)] };
  }
  if (type === "dismissed") {
    return { type, sheet: formSheets[rand(formSheets.length)] };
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
    assert.ok(
      [actual.next.pay, actual.next.confirm, actual.next.cardBill].filter((id) => id !== null).length <= 1,
      `${label} left two ids set`
    );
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

// N2: the card bill sheet round trip. A closed PaySheet cannot read or forget the card's receipt (design D4).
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
  const key = requestKey("checking", 800, "savings");

  apply({ type: "dismissed", sheet: "cardBill" });
  const id = requestIdFor(request, key, "K");
  request = startRequest(id, key);
  apply({ type: "start", sheet: "cardBill", id });
  assert.equal(sheet.cardBill, "K");
  assert.equal(request?.id, "K");

  const done = { fromAccountId: "savings", toAccountId: "checking", amount: 800 };
  request = completeRequest(request, "K", done);
  assert.deepEqual(receiptOf(request, sheet.cardBill), done, "the card bill sheet shows its receipt");
  assert.equal(receiptOf(request, sheet.pay), null, "a closed PaySheet cannot read the card's receipt");

  apply({ type: "dismissed", sheet: "pay" });
  assert.equal(sheet.cardBill, "K", "a later PaySheet dismissal leaves the card slot");
  assert.equal(request?.id, "K", "a later PaySheet dismissal leaves the card's request alive");
  assert.deepEqual(receiptOf(request, sheet.cardBill), done);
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

// The card bill sheet is wired the same way: its starter starts without a drop, and its mount reports dismissals and reads its own slot.
{
  const { readFileSync } = await import("node:fs");
  const source = readFileSync(new URL("../context/PayFlowContext.tsx", import.meta.url), "utf8");
  const body = source.match(/function transferInFromCardBillSheet\([^)]*\): void \{([\s\S]*?)\n  \}/)?.[1];
  assert.ok(body, "transferInFromCardBillSheet not found in PayFlowContext.tsx");
  const startAt = body.indexOf("transferInCtx.start(");
  const eventAt = body.indexOf('applySheetEvent({ type: "start", sheet: "cardBill"');
  assert.ok(startAt !== -1 && eventAt !== -1 && startAt < eventAt, "transferInFromCardBillSheet must start the request, then record it for the cardBill slot");
  assert.ok(!body.includes('type: "drop"'), "transferInFromCardBillSheet must not drop: the sheet's dismissed event already ran");

  const mount = source.match(/<CardBillSheet\b[\s\S]*?\/>/)?.[0];
  assert.ok(mount, "<CardBillSheet /> mount not found in PayFlowContext.tsx");
  assert.ok(mount.includes('type: "dismissed", sheet: "cardBill"'), "the CardBillSheet mount reports its own dismissal");
  assert.ok(mount.includes("transferInId={sheetIds.cardBill}"), "the CardBillSheet mount reads the cardBill request id");

  const open = source.match(/openCardBillSheet: \([^)]*\) => \{([\s\S]*?)\n {6}\},/)?.[1];
  assert.ok(open, "openCardBillSheet entry not found in PayFlowContext.tsx");
  assert.ok(open.includes('applySheetEvent({ type: "present" })'), "openCardBillSheet applies the present event");

  assert.ok(!source.includes("payDismissed"), "PayFlowContext no longer uses the payDismissed event");
}

console.log("sheet-transfer-in-check: all rows pass");
