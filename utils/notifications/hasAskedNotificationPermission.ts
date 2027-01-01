import { PERMISSION_ASKED_VERSION } from "@/constants/preferences";

// Earlier builds wrote asked "true" even on Android 13+ where nothing had been asked, so only the current marker
// counts. Those builds also wrote enabled "false" when the person said no; that answer still stands.
export function hasAskedNotificationPermission(asked: string | null, enabled: string | null): boolean {
  if (asked === PERMISSION_ASKED_VERSION) {
    return true;
  }
  return asked !== null && enabled === "false";
}
