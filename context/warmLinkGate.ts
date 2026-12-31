import { useEffect } from "react";
import { router, type Href } from "expo-router";
import { nextWarmLinkGate, type TWarmLinkEvent, type TWarmLinkGate } from "@/utils/navigation/nextWarmLinkGate";

export interface TWarmLink {
  href: Href;
  isPush: boolean;
}

let gate: TWarmLinkGate<TWarmLink> = { isAppMounted: false, held: null };

function apply(event: TWarmLinkEvent<TWarmLink>) {
  const next = nextWarmLinkGate(gate, event);
  gate = next.gate;
  const { dispatch } = next;
  if (dispatch) {
    if (dispatch.isPush) {
      router.push(dispatch.href);
    } else {
      router.navigate(dispatch.href);
    }
  }
}

export function openWarmLink(link: TWarmLink): void {
  apply({ type: "link", link });
}

export function useWarmLinkGate(): void {
  useEffect(() => {
    apply({ type: "mounted" });
    return () => {
      apply({ type: "unmounted" });
    };
  }, []);
}
