export type TTransferInDone = { fromAccountId: string; toAccountId: string; amount: number };
// `key` names what the request asks for (see requestKey), so a repeat press for the same ask can reuse the pending id.
export type TTransferInRequest = { id: string; key: string; done: TTransferInDone | null } | null;

export function startRequest(id: string, key: string): TTransferInRequest {
  return { id, key, done: null };
}

// The same overdraft account, shortfall and source is the same ask. The shortfall is written as the /transfer amount param is.
export function requestKey(overdraftAccountId: string, shortfall: number, sourceId: string): string {
  return [overdraftAccountId, shortfall.toFixed(2), sourceId].join("|");
}

// A repeat press for the same ask while its request is pending (not completed, not forgotten) reuses the pending id,
// so the second /transfer push carries identical params and skipRepeatPush drops it. Anything else gets freshId.
export function requestIdFor(state: TTransferInRequest, key: string, freshId: string): string {
  if (state !== null && state.done === null && state.key === key) {
    return state.id;
  }
  return freshId;
}

// A stale id (the request was replaced or forgotten) returns the same reference, so the setState bails out.
export function completeRequest(state: TTransferInRequest, id: string, done: TTransferInDone): TTransferInRequest {
  if (state === null || state.id !== id) {
    return state;
  }
  return { id: state.id, key: state.key, done };
}

export function forgetRequest(state: TTransferInRequest, id: string | null | undefined): TTransferInRequest {
  if (state === null || state.id !== id) {
    return state;
  }
  return null;
}

export function receiptOf(state: TTransferInRequest, id: string | null | undefined): TTransferInDone | null {
  if (state === null || state.id !== id) {
    return null;
  }
  return state.done;
}

// Forget the receipt when the overdraft is still on the topped-up account (the Transfer in did not clear it),
// or when the caller's accounts no longer include it. No known account ids yet keeps it.
export function shouldForgetReceipt(
  done: TTransferInDone,
  accountIds: readonly (string | null | undefined)[],
  overdraftAccountId: string | undefined,
): boolean {
  if (overdraftAccountId === done.toAccountId) {
    return true;
  }
  const known = accountIds.filter((accountId) => accountId !== null && accountId !== undefined && accountId !== "");
  if (known.length === 0) {
    return false;
  }
  return !known.includes(done.toAccountId);
}
