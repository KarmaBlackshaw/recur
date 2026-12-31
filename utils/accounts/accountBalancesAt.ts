import dayjs from "dayjs";
import type { Account, AccountTransaction, CardBillOverride } from "@/types";
import { cardLedger } from "@/utils/accounts/cardLedger";
import { isBillCard } from "@/utils/accounts/isBillCard";
import { inEffectTransactions } from "@/utils/reversals/inEffectTransactions";

type TimedRow = { row: AccountTransaction; ms: number };

// First index whose value is >= `value`; `sorted.length` when every value is smaller.
function lowerBound(sorted: number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (sorted[mid] < value) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

function cumulative(buckets: number[]): number[] {
  let running = 0;
  return buckets.map((amount) => {
    running += amount;
    return running;
  });
}

// Sums each row into the first checkpoint at or after its time, clamped to [first, last]; rows after `last` drop out.
function bucketSums(rows: { amount: number; ms: number }[], checkpoints: number[], first: number, last: number): number[] {
  const buckets = new Array<number>(last - first + 1).fill(0);
  for (const { amount, ms } of rows) {
    const index = lowerBound(checkpoints, ms);
    if (index <= last) {
      buckets[Math.max(index, first) - first] += amount;
    }
  }
  return buckets;
}

// A reversal is exactly -original on the same account, so the raw prefix equals the in-effect value.
function identityBalances(rows: TimedRow[], checkpoints: number[]): number[] {
  const flat = rows.map(({ row, ms }) => ({ amount: row.amount, ms }));
  return cumulative(bucketSums(flat, checkpoints, 0, checkpoints.length - 1));
}

// A reversal changes what a typed statement measures its unlogged part against, so the raw prefix is wrong on a
// billable card. Checkpoints that share the same applied reversals share one in-effect ledger.
function cardBalances(a: {
  account: Account;
  rows: TimedRow[];
  billOverrides: CardBillOverride[];
  checkpoints: number[];
}): number[] {
  const { account, rows, billOverrides, checkpoints } = a;
  const reversalTimes = rows
    .filter(({ row }) => row.kind === "reversal")
    .map(({ ms }) => ms)
    .sort((x, y) => x - y);

  let applied = 0;
  const appliedAt = checkpoints.map((at) => {
    while (applied < reversalTimes.length && reversalTimes[applied] <= at) {
      applied++;
    }
    return applied;
  });

  const balances: number[] = [];
  let groupStart = 0;
  while (groupStart < checkpoints.length) {
    let groupEnd = groupStart;
    while (groupEnd + 1 < checkpoints.length && appliedAt[groupEnd + 1] === appliedAt[groupStart]) {
      groupEnd++;
    }
    const txns = inEffectTransactions(rows.filter(({ ms }) => ms <= checkpoints[groupEnd]).map(({ row }) => row));
    // cardLedger sorts by the createdAt string, not by milliseconds, so bucket by parsed time instead of by position.
    const ledger = cardLedger({ account, txns, billOverrides }).map((row) => ({
      amount: row.amount,
      ms: dayjs(row.createdAt).valueOf(),
    }));
    balances.push(...cumulative(bucketSums(ledger, checkpoints, groupStart, groupEnd)));
    groupStart = groupEnd + 1;
  }
  return balances;
}

// Every account's unrounded balance at each ascending checkpoint, by the rules accountBalances applies today.
export function accountBalancesAt(a: {
  accounts: Account[];
  ledger: AccountTransaction[];
  billOverrides: CardBillOverride[];
  checkpoints: number[];
}): Record<string, number>[] {
  const { accounts, ledger, billOverrides, checkpoints } = a;
  if (checkpoints.length === 0) {
    return [];
  }

  const rowsByAccount = new Map<string, TimedRow[]>();
  for (const account of accounts) {
    rowsByAccount.set(account.id, []);
  }
  for (const row of ledger) {
    rowsByAccount.get(row.accountId)?.push({ row, ms: dayjs(row.createdAt).valueOf() });
  }

  const result = checkpoints.map(() => ({}) as Record<string, number>);
  for (const account of accounts) {
    const rows = rowsByAccount.get(account.id) ?? [];
    const balances = isBillCard(account)
      ? cardBalances({ account, rows, billOverrides, checkpoints })
      : identityBalances(rows, checkpoints);
    balances.forEach((balance, i) => {
      result[i][account.id] = balance;
    });
  }
  return result;
}
