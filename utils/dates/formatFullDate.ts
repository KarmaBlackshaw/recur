import dayjs from "dayjs";

export function formatFullDate(date: string | Date): string {
  return dayjs(date).format("MMM D, YYYY");
}
