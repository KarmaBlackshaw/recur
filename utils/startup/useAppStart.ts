import { useReducer, useState } from "react";
import { startDatabase } from "@/db/startup";
import { cacheResolved } from "@/utils/cacheResolved";
import { delay } from "@/utils/async/delay";
import { useMount } from "@/utils/useMount";
import { startupReducer, type TStartupState } from "@/utils/startup/startupReducer";

const RETRY_MIN_SPINNER_MS = 400;

export interface TAppStart {
  state: TStartupState;
  retry: () => Promise<void>;
}

export function useAppStart(): TAppStart {
  const [state, dispatch] = useReducer(startupReducer, { phase: "starting" });
  const [start] = useState(() => cacheResolved(startDatabase));

  async function runStart(minFailureMs: number): Promise<void> {
    const startedAt = Date.now();
    try {
      const lockPrefs = await start();
      dispatch({ type: "succeeded", lockPrefs });
    } catch (error) {
      console.error("Starting the database failed", error);
      const remaining = minFailureMs - (Date.now() - startedAt);
      if (remaining > 0) {
        await delay(remaining);
      }
      dispatch({ type: "failed" });
    }
  }

  useMount(() => runStart(0));

  async function retry(): Promise<void> {
    dispatch({ type: "retry" });
    await runStart(RETRY_MIN_SPINNER_MS);
  }

  return { state, retry };
}
