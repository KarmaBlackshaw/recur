interface TCanRestorePayConfirmInput {
  isPaid: boolean;
  bill: number | null;
}

export function canRestorePayConfirm({ isPaid, bill }: TCanRestorePayConfirmInput): boolean {
  return !isPaid && bill != null;
}
