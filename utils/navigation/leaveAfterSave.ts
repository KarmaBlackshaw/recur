import { router } from "expo-router";

import { afterSaveRoute, type TAfterSaveInput } from "@/utils/navigation/afterSaveRoute";

export function leaveAfterSave(saved: Omit<TAfterSaveInput, "token">): void {
  // A fresh token per save: Activity clears its keyword only when `reset` changes.
  const next = afterSaveRoute({ ...saved, token: String(Date.now()) });
  if (next.kind === "activity") {
    // dismissTo pops to the existing (tabs); navigate would stack a second (tabs) over the form.
    router.dismissTo(next.href);
    return;
  }
  router.back();
}
