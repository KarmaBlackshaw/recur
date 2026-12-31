import type { TAppLockPrefs } from "@/types";

export type TStartupState =
  | { phase: "starting" }
  | { phase: "failed"; isRetrying: boolean }
  | { phase: "ready"; lockPrefs: TAppLockPrefs };

export type TStartupEvent = { type: "succeeded"; lockPrefs: TAppLockPrefs } | { type: "failed" } | { type: "retry" };

export function startupReducer(state: TStartupState, event: TStartupEvent): TStartupState {
  if (state.phase === "ready") {
    return state;
  }
  if (event.type === "succeeded") {
    return { phase: "ready", lockPrefs: event.lockPrefs };
  }
  if (state.phase === "starting") {
    return event.type === "failed" ? { phase: "failed", isRetrying: false } : state;
  }
  if (event.type === "retry") {
    return state.isRetrying ? state : { phase: "failed", isRetrying: true };
  }
  return state.isRetrying ? { phase: "failed", isRetrying: false } : state;
}
