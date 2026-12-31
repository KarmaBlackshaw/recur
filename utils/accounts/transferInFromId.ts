import type { TSourceBalance } from "@/utils/accounts/transferInSource";
import { maxBy } from "@/utils/collections";

interface TTransferInFromIdInput {
  toAccountId: string;
  fromAccountId: string | undefined;
  sources: readonly TSourceBalance[];
}

export function transferInFromId({ toAccountId, fromAccountId, sources }: TTransferInFromIdInput): string {
  if (fromAccountId) {
    const isValid = fromAccountId !== toAccountId && sources.some((source) => source.id === fromAccountId);
    return isValid ? fromAccountId : "";
  }
  const others = sources.filter((source) => source.id !== toAccountId);
  return maxBy(others, (source) => source.balance)?.id ?? "";
}
