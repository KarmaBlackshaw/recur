import { toCents } from "@/utils/accounts/toCents";
import { maxBy } from "@/utils/collections";

export type TSourceBalance = { id: string; balance: number };

type TShortfallSourceInput = {
  overdraftAccountId: string;
  shortfall: number;
  sources: readonly TSourceBalance[];
  excludeIds?: readonly (string | undefined)[];
};

export function shortfallSource({ overdraftAccountId, shortfall, sources, excludeIds = [] }: TShortfallSourceInput): string | undefined {
  const candidates = sources.filter((source) => source.id !== overdraftAccountId && !excludeIds.includes(source.id));
  const richest = maxBy(candidates, (source) => source.balance);
  if (!richest || toCents(richest.balance) < toCents(shortfall)) {
    return undefined;
  }
  return richest.id;
}
