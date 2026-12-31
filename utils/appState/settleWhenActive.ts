export interface TAppStateSource {
  currentState: () => string | null | undefined;
  // Matches AppState.addEventListener("change", …); undefined when nothing can fire (RNW with no DOM).
  onChange: (listener: (state: string) => void) => { remove: () => void } | undefined;
}

type TOutcome<T> = { ok: true; value: T } | { ok: false; error: unknown };

// Runs `task`, then hands back its result only once the app is "active" again. On Android a picker or share sheet
// resolves from onActivityResult, before onResume, while DialogModule is not yet in the foreground, so an Alert.alert
// shown right after is silently lost. Waits only from "background" / "inactive"; any other state (or no subscription) never waits.
export async function settleWhenActive<T>(task: () => Promise<T>, source: TAppStateSource): Promise<T> {
  let outcome: TOutcome<T>;
  try {
    outcome = { ok: true, value: await task() };
  } catch (error) {
    outcome = { ok: false, error };
  }

  const state = source.currentState();
  if (state === "background" || state === "inactive") {
    await new Promise<void>((resolve) => {
      const subscription = source.onChange((next) => {
        if (next !== "active") {
          return;
        }
        subscription?.remove();
        resolve();
      });
      if (subscription === undefined) {
        resolve();
      }
    });
  }

  if (!outcome.ok) {
    throw outcome.error;
  }
  return outcome.value;
}
