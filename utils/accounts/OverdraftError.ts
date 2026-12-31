import { formatAmount } from "@/utils/formatAmount";
import type { TOverdraft } from "@/utils/accounts/findOverdraft";
import type { Account } from "@/types";

export class OverdraftError extends Error {
  readonly account: Account;
  readonly shortfall: number;
  readonly available: number;

  constructor({ account, shortfall, available }: TOverdraft & { available: number }) {
    super(`Not enough in ${account.name}, ${formatAmount(shortfall)} short.`);
    this.name = "OverdraftError";
    this.account = account;
    this.shortfall = shortfall;
    this.available = available;
  }
}
