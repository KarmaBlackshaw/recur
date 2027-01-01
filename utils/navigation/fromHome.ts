import { HOME_ORIGIN } from "@/constants/formOrigin";

export function fromHome(href: string): string {
  return `${href}${href.includes("?") ? "&" : "?"}from=${HOME_ORIGIN}`;
}
