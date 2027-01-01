import { useCallback, useEffect, useState } from "react";
import { useTransferIn } from "@/context/TransferInContext";
import type { OverdraftError } from "@/utils/accounts/OverdraftError";
import { shouldForgetReceipt, type TTransferInDone } from "@/utils/accounts/transferInRequest";

// Call at a screen or sheet top level, never inside a Controller render.
// Returns the receipt already filtered in the same render, and forgets a stale one in an effect.
export function useTransferInReceipt(
  id: string | null | undefined,
  accountIds: readonly (string | null | undefined)[],
  overdraftAccountId: string | undefined,
): TTransferInDone | null {
  const { receiptOf, forget } = useTransferIn();
  const receipt = receiptOf(id);
  const isStale = receipt !== null && shouldForgetReceipt(receipt, accountIds, overdraftAccountId);

  useEffect(() => {
    if (isStale) {
      forget(id);
    }
  }, [isStale, id, forget]);

  if (receipt === null || isStale) {
    return null;
  }
  return receipt;
}

export function useTransferInFlow(
  accountIds: readonly (string | null | undefined)[],
  overdraftAccountId: string | undefined,
): {
  receipt: TTransferInDone | null;
  transferIn: (overdraft: OverdraftError, sourceId: string) => void;
} {
  const { start, forget } = useTransferIn();
  const [id, setId] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      forget(id);
    };
  }, [id, forget]);

  const transferIn = useCallback(
    (overdraft: OverdraftError, sourceId: string): void => {
      // start replaces any earlier request itself; forgetting the previous id first would make a second tap mint a new id.
      setId(start(overdraft, sourceId));
    },
    [start],
  );

  const receipt = useTransferInReceipt(id, accountIds, overdraftAccountId);
  return { receipt, transferIn };
}
