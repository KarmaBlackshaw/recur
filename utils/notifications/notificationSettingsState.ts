import type { TNotificationPermissionState } from "@/utils/notifications/classifyNotificationPermission";

type TNotificationSettingsInput = {
  isEnabled: boolean;
  permissionState: TNotificationPermissionState | null;
  hasAsked: boolean;
  wasRefused: boolean;
};

type TNotificationSettingsState = {
  isSwitchOn: boolean;
  isBannerShown: boolean;
};

// The switch is on only with the permission, and the banner only without it, so they can't show together. The
// banner appears when the system has said no after the person wanted reminders: a refusal in Settings, a
// permission taken back, or one that can't be asked for any more.
export function notificationSettingsState({
  isEnabled,
  permissionState,
  hasAsked,
  wasRefused,
}: TNotificationSettingsInput): TNotificationSettingsState {
  if (permissionState === null) {
    return { isSwitchOn: false, isBannerShown: false };
  }
  const isGranted = permissionState === "granted";
  const isOffAfterWanting = isEnabled && (permissionState === "blocked" || hasAsked);
  return {
    isSwitchOn: isEnabled && isGranted,
    isBannerShown: !isGranted && (wasRefused || isOffAfterWanting),
  };
}
