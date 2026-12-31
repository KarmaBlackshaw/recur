import { DEFAULT_LOCK_AFTER_MINUTES, LOCK_AFTER_MINUTES } from "@/constants/appLock";

export function parseLockAfter(saved: string | null): number {
  const minutes = Number(saved);
  return saved !== null && LOCK_AFTER_MINUTES.some((option) => option === minutes) ? minutes : DEFAULT_LOCK_AFTER_MINUTES;
}
