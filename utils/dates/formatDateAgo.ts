import dayjs from "dayjs";

function agoOf(days: number, months: number): string {
  if (months >= 12) {
    const years = Math.floor(months / 12);
    return years === 1 ? "1 year ago" : `${years} years ago`;
  }
  if (months >= 1) {
    return months === 1 ? "1 month ago" : `${months} months ago`;
  }
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

export function formatDateAgo(date: string | Date, today: string | Date = new Date()): string {
  const day = dayjs(date).startOf("day");
  const now = dayjs(today).startOf("day");
  const full = day.format("MMM D, YYYY");
  const days = now.diff(day, "day");
  if (days < 0) {
    return full;
  }
  if (days === 0) {
    return `Today · ${full}`;
  }
  return `${full} · ${agoOf(days, now.diff(day, "month"))}`;
}
