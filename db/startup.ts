import { getDB } from "@/db/schema";
import { getPreference } from "@/db/preferences";
import { PREF_APP_LOCK_AFTER_MINUTES, PREF_APP_LOCK_ENABLED } from "@/constants/preferences";
import { parseLockAfter } from "@/utils/appLock/parseLockAfter";
import type { TAppLockPrefs } from "@/types";

export async function startDatabase(): Promise<TAppLockPrefs> {
  const db = await getDB();
  const [enabledValue, afterValue] = await Promise.all([
    getPreference(PREF_APP_LOCK_ENABLED, db),
    getPreference(PREF_APP_LOCK_AFTER_MINUTES, db),
  ]);
  return { isEnabled: enabledValue === "true", lockAfterMinutes: parseLockAfter(afterValue) };
}
