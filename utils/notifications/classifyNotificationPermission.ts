import type * as Notifications from "expo-notifications";

// "can-ask" is the test for showing the system prompt: Android 13+ reports a fresh install as denied with
// canAskAgain true, so the status alone can't tell "never asked" from "refused".
export type TNotificationPermissionState = "granted" | "can-ask" | "blocked";

export function classifyNotificationPermission(
  response: Pick<Notifications.PermissionResponse, "status" | "canAskAgain">,
): TNotificationPermissionState {
  if (response.status === "granted") {
    return "granted";
  }
  if (response.canAskAgain) {
    return "can-ask";
  }
  return "blocked";
}
