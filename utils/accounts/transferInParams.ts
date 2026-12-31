import type { TOverdraft } from "@/utils/accounts/findOverdraft";

export type TTransferInParams = {
  toAccountId: string;
  amount: string;
  fromAccountId?: string;
  transferInId?: string;
};

export function transferInParams(
  { account, shortfall }: TOverdraft,
  fromAccountId?: string,
  transferInId?: string,
): TTransferInParams {
  return {
    toAccountId: account.id,
    amount: shortfall.toFixed(2),
    ...(fromAccountId ? { fromAccountId } : {}),
    ...(transferInId ? { transferInId } : {}),
  };
}
