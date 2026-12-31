import { shortfallSource } from "@/utils/accounts/shortfallSource";
import type { TSourceBalance } from "@/utils/accounts/shortfallSource";

export type { TSourceBalance } from "@/utils/accounts/shortfallSource";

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
  return shortfallSource({ overdraftAccountId, shortfall, sources, excludeIds: [fromId, toId] });
}
