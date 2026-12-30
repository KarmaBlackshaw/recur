import { isRecord, isString } from "@/utils/backup/guards";

export function parsePreferences(value: unknown): Record<string, string> | null {
  if (!isRecord(value)) {
    return null;
  }
  const preferences: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!isString(entry)) {
      return null;
    }
    preferences[key] = entry;
  }
  return preferences;
}
