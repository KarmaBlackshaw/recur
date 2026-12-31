import { registerHooks } from "node:module";

const root = new URL("../../", import.meta.url);
const shims = {
  "expo-sqlite": new URL("./expo-sqlite.mjs", import.meta.url).href,
  "expo-file-system/legacy": new URL("./expo-file-system.mjs", import.meta.url).href,
  "@/utils/systemScreens": new URL("./systemScreens.mjs", import.meta.url).href,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(shims, specifier)) {
      return nextResolve(shims[specifier], context);
    }
    if (specifier.startsWith("@/")) {
      return nextResolve(new URL(`${specifier.slice(2)}.ts`, root).href, context);
    }
    return nextResolve(specifier, context);
  },
});
