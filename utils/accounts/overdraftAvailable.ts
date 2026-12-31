import { toCents } from "@/utils/accounts/toCents";
import type { TBalanceChange, TOverdraft } from "@/utils/accounts/findOverdraft";

// The overdrawn account's balance with this save's replaced rows freed. findOverdraft computes
// next = balance - replaced + Σ changes and shortfall = -next, so balance - replaced = -shortfall - Σ changes.
export function overdraftAvailable(overdraft: TOverdraft, changes: readonly TBalanceChange[]): number {
  const changed = changes.reduce((sum, change) => (change.accountId === overdraft.account.id ? sum + toCents(change.amount) : sum), 0);
  return (-toCents(overdraft.shortfall) - changed) / 100;
}
