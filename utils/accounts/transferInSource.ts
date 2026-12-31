import { toCents } from "@/utils/accounts/toCents";
import { maxBy } from "@/utils/collections";

export interface TSourceBalance {
  id: string;
  balance: number;
}

export interface TTransferInSourceInput {
  overdraftAccountId: string;
  shortfall: number;
  fromId: string;
  toId: string;
  isTransferIn: boolean;
  sources: readonly TSourceBalance[];
}

export function transferInSource({ overdraftAccountId, shortfall, fromId, toId, isTransferIn, sources }: TTransferInSourceInput): string | undefined {
  if (isTransferIn) {
    return undefined;
  }
  const candidates = sources.filter((source) => source.id !== overdraftAccountId && source.id !== fromId && source.id !== toId);
  const richest = maxBy(candidates, (source) => source.balance);
  if (!richest || toCents(richest.balance) < toCents(shortfall)) {
    return undefined;
  }
  return richest.id;
}
