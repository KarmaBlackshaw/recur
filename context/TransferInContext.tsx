import React, { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { newId } from "@/db/accountTransactions";
import type { TOverdraft } from "@/utils/accounts/findOverdraft";
import { transferIn } from "@/utils/accounts/transferIn";
import {
  completeRequest,
  forgetRequest,
  receiptOf as receiptOfRequest,
  requestIdFor,
  requestKey,
  startRequest,
  type TTransferInDone,
  type TTransferInRequest,
} from "@/utils/accounts/transferInRequest";

export type TTransferInContext = {
  start: (overdraft: TOverdraft, sourceId: string) => string;
  complete: (id: string, done: TTransferInDone) => void;
  forget: (id: string | null | undefined) => void;
  receiptOf: (id: string | null | undefined) => TTransferInDone | null;
};

const TransferInContext = createContext<TTransferInContext | null>(null);

export function TransferInProvider(props: { children: ReactNode }): React.JSX.Element {
  const [request, setRequest] = useState<TTransferInRequest>(null);
  // Mirrors the slot synchronously: a second press in the same frame must see the first one pending.
  const requestRef = useRef<TTransferInRequest>(null);

  const commit = useCallback((next: TTransferInRequest): void => {
    requestRef.current = next;
    setRequest(next);
  }, []);

  const start = useCallback(
    (overdraft: TOverdraft, sourceId: string): string => {
      const key = requestKey(overdraft.account.id, overdraft.shortfall, sourceId);
      const id = requestIdFor(requestRef.current, key, newId());
      if (requestRef.current?.id !== id) {
        commit(startRequest(id, key));
      }
      transferIn(overdraft, sourceId, id);
      return id;
    },
    [commit],
  );

  const complete = useCallback(
    (id: string, done: TTransferInDone): void => {
      commit(completeRequest(requestRef.current, id, done));
    },
    [commit],
  );

  const forget = useCallback(
    (id: string | null | undefined): void => {
      commit(forgetRequest(requestRef.current, id));
    },
    [commit],
  );

  const receiptOf = useCallback((id: string | null | undefined): TTransferInDone | null => receiptOfRequest(request, id), [request]);

  const value = useMemo<TTransferInContext>(() => ({ start, complete, forget, receiptOf }), [start, complete, forget, receiptOf]);

  return <TransferInContext.Provider value={value}>{props.children}</TransferInContext.Provider>;
}

export function useTransferIn(): TTransferInContext {
  const ctx = useContext(TransferInContext);
  if (!ctx) {
    throw new Error("useTransferIn must be used within TransferInProvider");
  }
  return ctx;
}
