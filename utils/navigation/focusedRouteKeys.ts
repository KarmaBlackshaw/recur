export interface TNavTree {
  type?: string;
  index?: number;
  routes: readonly { key?: string; state?: TNavTree }[];
}

export function focusedRouteKeys(state: TNavTree | undefined): string[] {
  const keys: string[] = [];
  let node = state;
  while (node !== undefined) {
    const route = node.routes[node.index ?? node.routes.length - 1];
    if (route === undefined || route.key === undefined) {
      break;
    }
    keys.push(route.key);
    node = route.state;
  }
  return keys;
}
