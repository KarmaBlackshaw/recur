import type { TOriginReturn } from "@/utils/navigation/returnToOrigin";

export type TParkedDraftAction = "wait" | "restore" | "drop";

export function parkedDraftStep(
  result: TOriginReturn,
  hasLeft: boolean,
): { action: TParkedDraftAction; hasLeft: boolean } {
  if (result === "away") {
    return { action: "wait", hasLeft: true };
  }
  if (result === "back") {
    return { action: hasLeft ? "restore" : "wait", hasLeft };
  }
  return { action: "drop", hasLeft };
}
