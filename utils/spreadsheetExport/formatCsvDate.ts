import dayjs from "dayjs";

export function formatCsvDate(date: Date): string {
  return dayjs(date).format("YYYY-MM-DD");
}
