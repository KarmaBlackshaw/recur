import * as Notifications from "expo-notifications";
import {
  classifyNotificationPermission,
  type TNotificationPermissionState,
} from "@/utils/notifications/classifyNotificationPermission";

export async function getNotificationPermissionState(): Promise<TNotificationPermissionState> {
  const response = await Notifications.getPermissionsAsync();
  return classifyNotificationPermission(response);
}
