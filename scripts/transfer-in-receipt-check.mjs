import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../", import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      return nextResolve(new URL(`${specifier.slice(2)}.ts`, root).href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { startRequest, completeRequest, forgetRequest, receiptOf, shouldForgetReceipt, requestKey, requestIdFor } = await import(
  "../utils/accounts/transferInRequest.ts"
);

const doneA = { fromAccountId: "savings", toAccountId: "checking", amount: 150 };
const doneB = { fromAccountId: "wallet", toAccountId: "savings", amount: 20.5 };

// startRequest
assert.deepEqual(startRequest("a", "k"), { id: "a", key: "k", done: null }, "start opens an empty slot");
{
  const first = completeRequest(startRequest("a", "k"), "a", doneA);
  assert.deepEqual(first, { id: "a", key: "k", done: doneA });
  assert.deepEqual(startRequest("a", "k"), { id: "a", key: "k", done: null }, "start(a) twice resets done to null");
  assert.deepEqual(startRequest("b", "k2"), { id: "b", key: "k2", done: null }, "a new start replaces the earlier request");
}

// completeRequest
{
  const started = startRequest("a", "k");
  assert.deepEqual(completeRequest(started, "a", doneA), { id: "a", key: "k", done: doneA }, "matching id sets done");
  assert.equal(completeRequest(started, "stale", doneA), started, "stale id returns the same reference");
  assert.equal(completeRequest(null, "a", doneA), null, "null state stays null");
  const done = completeRequest(started, "a", doneA);
  assert.deepEqual(completeRequest(done, "a", doneB), { id: "a", key: "k", done: doneB }, "a second complete overwrites done");
}

// forgetRequest
{
  const started = startRequest("a", "k");
  assert.equal(forgetRequest(started, "a"), null, "matching id clears the slot");
  assert.equal(forgetRequest(started, "stale"), started, "stale id returns the same reference");
  assert.equal(forgetRequest(started, null), started, "null id returns the same reference");
  assert.equal(forgetRequest(started, undefined), started, "undefined id returns the same reference");
  assert.equal(forgetRequest(null, "a"), null, "null state returns null");
}

// receiptOf
{
  const started = startRequest("a", "k");
  const done = completeRequest(started, "a", doneA);
  assert.equal(receiptOf(done, "a"), doneA, "the matching id reads done");
  assert.equal(receiptOf(done, "b"), null, "another id reads null");
  assert.equal(receiptOf(started, "a"), null, "done === null reads null");
  assert.equal(receiptOf(null, "a"), null, "null state reads null");
  assert.equal(receiptOf(done, null), null, "null id reads null");
  assert.equal(receiptOf(done, undefined), null, "undefined id reads null");
}

// PayFlow ordering: a late forget / complete for the old request never touches the new one
{
  let state = startRequest("A", "kA");
  state = completeRequest(state, "A", doneA);
  state = startRequest("B", "kB");
  const afterForget = forgetRequest(state, "A");
  assert.equal(afterForget, state, "forget(A) after start(B) is a same-reference no-op");
  assert.deepEqual(afterForget, { id: "B", key: "kB", done: null }, "state is still B");
  assert.equal(receiptOf(afterForget, "A"), null, "A has no receipt once B started");
  const afterComplete = completeRequest(state, "A", doneA);
  assert.equal(afterComplete, state, "a stale complete(A) does not write B");
  assert.equal(receiptOf(afterComplete, "B"), null, "B still has no receipt");
}

// requestKey: the exact ask, the shortfall written as the /transfer amount param is
assert.equal(requestKey("checking", 2000, "savings"), "checking|2000.00|savings");
assert.equal(requestKey("checking", 150.3, "wallet"), "checking|150.30|wallet");
assert.notEqual(requestKey("checking", 2000, "savings"), requestKey("checking", 2000.01, "savings"), "one cent apart is another ask");

// requestIdFor: a repeat press for the same ask while pending reuses the pending id (a double-tap pushes identical params)
{
  const key = requestKey("checking", 2000, "savings");
  const pending = startRequest("id1", key);
  assert.equal(requestIdFor(null, key, "fresh"), "fresh", "no request: the fresh id");
  assert.equal(requestIdFor(pending, key, "fresh"), "id1", "same ask while pending: the pending id");
  assert.equal(requestIdFor(pending, requestKey("checking", 2500, "savings"), "fresh"), "fresh", "another amount: a new id");
  assert.equal(requestIdFor(pending, requestKey("checking", 2000, "wallet"), "fresh"), "fresh", "another source: a new id");
  assert.equal(requestIdFor(pending, requestKey("credit", 2000, "savings"), "fresh"), "fresh", "another account: a new id");
  assert.equal(requestIdFor(completeRequest(pending, "id1", doneA), key, "fresh"), "fresh", "after complete: a new id");
  assert.equal(requestIdFor(forgetRequest(pending, "id1"), key, "fresh"), "fresh", "after forget: a new id");
  // the second press after Back from /transfer (still pending) reuses it; replacing it with another ask then asking again mints anew
  const other = startRequest("id2", requestKey("checking", 2500, "savings"));
  assert.equal(requestIdFor(other, key, "fresh"), "fresh", "the slot holds another ask: a new id");
}

// shouldForgetReceipt: done.toAccountId = "checking", overdraftAccountId undefined
{
  const done = { fromAccountId: "savings", toAccountId: "checking", amount: 150 };
  const forget = (ids, overdraftId) => shouldForgetReceipt(done, ids, overdraftId);
  assert.equal(forget(["checking"], undefined), false, "still on the topped-up account");
  assert.equal(forget(["savings", "checking"], undefined), false, "an edit's old account keeps it");
  assert.equal(forget(["savings"], undefined), true, "moved to another account forgets");
  assert.equal(forget([], undefined), false, "no ids keeps");
  assert.equal(forget([undefined], undefined), false, "[undefined] keeps");
  assert.equal(forget([null, ""], undefined), false, "[null, empty] keeps");
  assert.equal(forget([undefined, "savings"], undefined), true, "one known id that does not match forgets");
  assert.equal(forget(["checking", "x"], undefined), false, "any known match keeps");

  // r3: the overdraft argument
  assert.equal(forget(["checking"], "checking"), true, "partial Transfer in: the overdraft is still there, forget");
  assert.equal(forget(["checking"], "savings"), false, "overdraft elsewhere: keep parked");
  assert.equal(forget(["checking"], undefined), false, "no overdraft: keep");
  assert.equal(forget([], "checking"), true, "the overdraft rule runs before the no-ids keep");
  assert.equal(forget(["savings"], "savings"), true, "a known id that is not the topped-up account forgets whatever the overdraft");
}

// Sweep: LCG, 200 ops of start / complete / forget against a reference model
{
  let seed = 20261231;
  const next = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  const ids = ["a", "b", "c", null, undefined];
  const dones = [doneA, doneB];
  let state = null;
  let model = null;
  let sameReference = 0;
  let reusedPresses = 0;
  for (let i = 0; i < 200; i += 1) {
    const op = next(4);
    const id = ids[next(ids.length)];
    const done = dones[next(dones.length)];
    const before = state;
    if (op === 3) {
      // a callout press: reuse the pending id for the same ask, else start a fresh one
      const key = next(2) === 0 ? "x" : "y";
      const pressId = requestIdFor(state, key, `n${i}`);
      const reuses = model !== null && model.done === null && model.key === key;
      assert.equal(pressId, reuses ? model.id : `n${i}`, `op ${i}: a press reuses the pending id only for the same ask`);
      if (!reuses) {
        state = startRequest(pressId, key);
        model = { id: pressId, key, done: null };
      } else {
        assert.equal(state, before, `op ${i}: a reused press leaves the slot alone`);
        reusedPresses += 1;
      }
    } else if (op === 0) {
      const startId = typeof id === "string" ? id : "a";
      const startKey = `k${startId}`;
      state = startRequest(startId, startKey);
      model = { id: startId, key: startKey, done: null };
    } else if (op === 1) {
      const matches = model !== null && model.id === id;
      state = completeRequest(state, id, done);
      if (matches) {
        model = { id: model.id, key: model.key, done };
      } else {
        assert.equal(state, before, `op ${i}: a non-current complete returns the same reference`);
        sameReference += 1;
      }
    } else {
      const matches = model !== null && model.id === id;
      state = forgetRequest(state, id);
      if (matches) {
        model = null;
      } else {
        assert.equal(state, before, `op ${i}: a non-current forget returns the same reference`);
        sameReference += 1;
      }
    }
    assert.deepEqual(state, model, `op ${i}: state equals the model`);
    for (const probe of ids) {
      const receipt = receiptOf(state, probe);
      if (receipt !== null) {
        assert.ok(state !== null && probe === state.id, `op ${i}: a receipt only for the current id`);
        assert.equal(receipt, state.done, `op ${i}: the receipt is the slot's done`);
      }
    }
  }
  assert.ok(sameReference > 0, "the sweep hit the same-reference no-op path");
  assert.ok(reusedPresses > 0, "the sweep hit the reused-press path");
}

console.log("transfer-in-receipt-check: ok");
