import { router } from "expo-router";
import type { TOverdraft } from "@/utils/accounts/findOverdraft";
import { transferInParams } from "@/utils/accounts/transferInParams";

export function transferIn(overdraft: TOverdraft, fromAccountId?: string, transferInId?: string): void {
  router.push({
    pathname: "/transfer",
    params: transferInParams(overdraft, fromAccountId, transferInId),
  });
}
