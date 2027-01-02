import { Alert, Platform } from "react-native";
import { getPreference, setPreference } from "@/db/preferences";
import {
  PERMISSION_ASKED_VERSION,
  PREF_NOTIFICATIONS_ENABLED,
  PREF_NOTIFICATIONS_PERMISSION_ASKED,
} from "@/constants/preferences";
import { requestPermissions } from "@/utils/notifications";
import { getNotificationPermissionState } from "@/utils/notifications/getNotificationPermissionState";
import { hasAskedNotificationPermission } from "@/utils/notifications/hasAskedNotificationPermission";

// Asks for notification permission once, right after the first recurring bill or credit card with a due day is
// saved: the moment a reminder means something. Later ones, anyone who already answered, and a phone where the
// system can't ask (Android 12 and older, or a firm no) skip straight past. onSettled runs once an answer is
// stored, so the caller can schedule the reminders that answer allows.
export async function maybeAskForReminders(billName: string, onSettled?: () => void): Promise<void> {
  if (Platform.OS === "web") {
    return;
  }
  const asked = await getPreference(PREF_NOTIFICATIONS_PERMISSION_ASKED);
  const enabled = await getPreference(PREF_NOTIFICATIONS_ENABLED);
  if (hasAskedNotificationPermission(asked, enabled)) {
    return;
  }
  const permissionState = await getNotificationPermissionState();
  if (permissionState !== "can-ask") {
    await setPreference(PREF_NOTIFICATIONS_PERMISSION_ASKED, PERMISSION_ASKED_VERSION);
    return;
  }
  Alert.alert("Get reminders?", `Recur can remind you when ${billName} is due.`, [
    {
      text: "Not now",
      style: "cancel",
      onPress: async () => {
        await setPreference(PREF_NOTIFICATIONS_ENABLED, "false");
        await setPreference(PREF_NOTIFICATIONS_PERMISSION_ASKED, PERMISSION_ASKED_VERSION);
        onSettled?.();
      },
    },
    {
      text: "Turn on",
      onPress: async () => {
        const isGranted = await requestPermissions();
        await setPreference(PREF_NOTIFICATIONS_ENABLED, isGranted ? "true" : "false");
        await setPreference(PREF_NOTIFICATIONS_PERMISSION_ASKED, PERMISSION_ASKED_VERSION);
        onSettled?.();
      },
    },
  ]);
}
