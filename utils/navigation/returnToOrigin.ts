import { focusedRouteKeys, type TNavTree } from "@/utils/navigation/focusedRouteKeys";

export type TOriginReturn = "away" | "back" | "gone";

function navigatorAtDepth(state: TNavTree, focused: readonly string[], depth: number): TNavTree | undefined {
  let node: TNavTree | undefined = state;
  for (let level = 0; level < depth; level += 1) {
    node = node?.routes.find((route) => route.key === focused[level])?.state;
  }
  return node;
}

export function returnToOrigin(state: TNavTree | undefined, origin: readonly string[]): TOriginReturn {
  if (origin.length === 0) {
    return "gone";
  }
  if (state === undefined) {
    return "away";
  }
  const focused = focusedRouteKeys(state);
  let depth = 0;
  while (depth < origin.length && focused[depth] === origin[depth]) {
    depth += 1;
  }
  if (depth === origin.length) {
    return "back";
  }
  const node = navigatorAtDepth(state, focused, depth);
  if (node === undefined) {
    return "away";
  }
  const position = node.routes.findIndex((route) => route.key === origin[depth]);
  if (position === -1) {
    return "gone";
  }
  if (node.type === "stack" && position < (node.index ?? node.routes.length - 1)) {
    return "away";
  }
  return "gone";
}
