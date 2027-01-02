// What turning notifications on got from the system. "blocked" means an earlier firm no: it can't ask again, so
// only system Settings can allow them.
export type PermissionAnswer = "granted" | "refused" | "blocked";

type TNotificationToggleOutcome = {
  enabledPref: "true" | "false";
  isEnabled: boolean;
  wasRefused: boolean;
};

// A no at the prompt keeps reminders off and remembers why, so the banner can say so. Blocked is still saved as on:
// the switch reads on only once system Settings allows them, and the banner points there until then.
export function notificationToggleOutcome(isOn: boolean, answer: PermissionAnswer | null): TNotificationToggleOutcome {
  const isRefused = isOn && answer === "refused";
  const isEnabled = isOn && !isRefused;
  return { enabledPref: isEnabled ? "true" : "false", isEnabled, wasRefused: isRefused };
}
