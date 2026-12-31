import type { NetWorth } from "@/types";

export interface TNetWorthPart {
  key: "assets" | "lent" | "owed";
  label: "Assets" | "Lent" | "Owed";
  value: number;
}

export function netWorthParts({ assets, lent, owed }: Pick<NetWorth, "assets" | "lent" | "owed">): TNetWorthPart[] {
  const parts: TNetWorthPart[] = [{ key: "assets", label: "Assets", value: assets }];
  if (lent > 0) {
    parts.push({ key: "lent", label: "Lent", value: lent });
  }
  parts.push({ key: "owed", label: "Owed", value: owed });
  return parts;
}
