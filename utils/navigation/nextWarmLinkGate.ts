export interface TWarmLinkGate<TLink> {
  isAppMounted: boolean;
  held: TLink | null;
}

export type TWarmLinkEvent<TLink> = { type: "link"; link: TLink } | { type: "mounted" } | { type: "unmounted" };

export function nextWarmLinkGate<TLink>(
  gate: TWarmLinkGate<TLink>,
  event: TWarmLinkEvent<TLink>,
): { gate: TWarmLinkGate<TLink>; dispatch: TLink | null } {
  if (event.type === "mounted") {
    return { gate: { isAppMounted: true, held: null }, dispatch: gate.held };
  }
  if (event.type === "unmounted") {
    return { gate: { isAppMounted: false, held: null }, dispatch: null };
  }
  if (gate.isAppMounted) {
    return { gate, dispatch: event.link };
  }
  return { gate: { isAppMounted: false, held: event.link }, dispatch: null };
}
