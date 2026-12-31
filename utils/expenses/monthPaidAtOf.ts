import dayjs from "dayjs";

export function monthPaidAtOf({ paidAt, payments }: { paidAt: string; payments: { createdAt: string }[] }): string {
  return payments.reduce((latest, { createdAt }) => (dayjs(createdAt).isAfter(latest) ? createdAt : latest), paidAt);
}
