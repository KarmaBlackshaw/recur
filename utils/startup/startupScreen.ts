import type { TAppLockPrefs } from "@/types";
import type { TStartupState } from "@/utils/startup/startupReducer";

export type TStartupScreen =
  | { kind: "splash" }
  | { kind: "failed"; isRetrying: boolean }
  | { kind: "app"; lockPrefs: TAppLockPrefs };

export function startupScreen(state: TStartupState, isFontReady: boolean): TStartupScreen {
  if (!isFontReady || state.phase === "starting") {
    return { kind: "splash" };
  }
  if (state.phase === "failed") {
    return { kind: "failed", isRetrying: state.isRetrying };
  }
  return { kind: "app", lockPrefs: state.lockPrefs };
}
