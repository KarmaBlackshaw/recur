import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";

const root = new URL("..", import.meta.url);

// The module under test imports four packages that don't load in Node, so each becomes a small ESM stub whose
// components are distinct sentinels shared through globalThis. Platform.OS starts as "ios" (the import-time call must do
// nothing) and the module is imported again as "web" to prove the import-time call passes the real cssInterop binding.
const sentinel = (name) => Object.assign(() => null, { displayName: name });
const animated = {
  View: sentinel("Animated.View"),
  Text: sentinel("Animated.Text"),
  Image: sentinel("Animated.Image"),
  ScrollView: sentinel("Animated.ScrollView"),
};
const sheet = {
  BottomSheetView: sentinel("BottomSheetView"),
  BottomSheetTextInput: sentinel("BottomSheetTextInput"),
  BottomSheetScrollView: sentinel("BottomSheetScrollView"),
  BottomSheetFlatList: sentinel("BottomSheetFlatList"),
  BottomSheetSectionList: sentinel("BottomSheetSectionList"),
};
const importTimeCalls = [];
globalThis.__webCssInteropStub = {
  os: "ios",
  animated,
  sheet,
  cssInterop: (component, mapping) => {
    importTimeCalls.push({ component, mapping });
  },
};

const stubs = {
  "react-native": `export const Platform = { get OS() { return globalThis.__webCssInteropStub.os; } };`,
  nativewind: `export const cssInterop = globalThis.__webCssInteropStub.cssInterop;`,
  "react-native-reanimated": `export default globalThis.__webCssInteropStub.animated;`,
  "@gorhom/bottom-sheet": `const { sheet } = globalThis.__webCssInteropStub;
${Object.keys(sheet)
  .map((name) => `export const ${name} = sheet.${name};`)
  .join("\n")}`,
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(stubs, specifier)) {
      return { url: `data:text/javascript,${encodeURIComponent(stubs[specifier])}`, shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      return nextResolve(new URL(`${specifier.slice(2)}.ts`, root).href, context);
    }
    return nextResolve(specifier, context);
  },
});

const moduleUrl = new URL("utils/webCssInterop.ts", root).href;
const { registerWebCssInterop } = await import(moduleUrl);

assert.equal(importTimeCalls.length, 0, "importing the module on a non-web platform must not call cssInterop");

const STYLE = { className: "style" };
const STYLE_AND_CONTENT = { className: "style", contentContainerClassName: "contentContainerStyle" };
const expected = [
  ["Animated.View", animated.View, STYLE],
  ["Animated.Text", animated.Text, STYLE],
  ["Animated.Image", animated.Image, STYLE],
  ["Animated.ScrollView", animated.ScrollView, STYLE_AND_CONTENT],
  ["BottomSheetView", sheet.BottomSheetView, STYLE],
  [
    "BottomSheetTextInput",
    sheet.BottomSheetTextInput,
    { className: { target: "style", nativeStyleToProp: { textAlign: true } } },
  ],
  ["BottomSheetScrollView", sheet.BottomSheetScrollView, STYLE_AND_CONTENT],
  ["BottomSheetFlatList", sheet.BottomSheetFlatList, STYLE_AND_CONTENT],
  ["BottomSheetSectionList", sheet.BottomSheetSectionList, STYLE_AND_CONTENT],
];

// 1. Web registers exactly the expected components with the expected mappings; native registers nothing.
const record = (platform) => {
  const calls = [];
  registerWebCssInterop(platform, (component, mapping) => {
    calls.push({ component, mapping });
  });
  return calls;
};

// Matches by component identity, so the order the module registers in doesn't matter.
const assertRegistrations = (calls, where) => {
  assert.equal(calls.length, expected.length, `${where} registered ${calls.length} components, expected ${expected.length}`);
  for (const [name, component, mapping] of expected) {
    const matches = calls.filter((call) => call.component === component);
    assert.equal(matches.length, 1, `${where} registered ${name} ${matches.length} times, expected once`);
    assert.deepEqual(matches[0].mapping, mapping, `${where} registered ${name} with the wrong mapping`);
  }
};

const webCalls = record("web");
assertRegistrations(webCalls, "registerWebCssInterop(\"web\")");
for (const platform of ["android", "ios"]) {
  assert.equal(record(platform).length, 0, `${platform} must not register any component`);
}

// Importing the module on web must register through nativewind's cssInterop: that pins the real call site, not just the function.
globalThis.__webCssInteropStub.os = "web";
await import(`${moduleUrl}?web`);
assertRegistrations(importTimeCalls, "importing the module on web");

const nameOf = new Map(expected.map(([name, component]) => [component, name]));
const registeredNames = new Set(webCalls.map(({ component }) => nameOf.get(component)));

// 2. The root layout loads the module at app start.
const layout = readFileSync(new URL("app/_layout.tsx", root), "utf8");
assert.ok(layout.includes('import "@/utils/webCssInterop";'), 'app/_layout.tsx must contain import "@/utils/webCssInterop";');

// 3. Every Animated.* / BottomSheet* tag that carries a class prop is registered.
const TAG = /<(Animated\.\w+|BottomSheet\w*)\b/g;
const CLASS_PROP = /(?:^|\s)(?:className|contentContainerClassName)\s*=/;

// The tag's own attributes: text outside {...} and quotes, up to the first `>` that closes it (so `=>` in a prop is safe).
const ownAttributes = (source, start) => {
  let depth = 0;
  let quote = null;
  let attributes = "";
  for (let index = start; index < source.length; index += 1) {
    const char = source[index];
    if (quote) {
      if (char === quote && source[index - 1] !== "\\") {
        quote = null;
      }
      continue;
    }
    if (char === '"' || char === "'" || (char === "`" && depth > 0)) {
      quote = char;
      continue;
    }
    if (char === "{") {
      depth += 1;
      continue;
    }
    if (char === "}") {
      depth -= 1;
      continue;
    }
    if (depth === 0 && char === ">") {
      return attributes;
    }
    if (depth === 0) {
      attributes += char;
    }
  }
  return attributes;
};

const stylableTags = (source) => {
  const names = [];
  for (const match of source.matchAll(TAG)) {
    if (CLASS_PROP.test(ownAttributes(source, match.index + match[0].length))) {
      names.push(match[1]);
    }
  }
  return names;
};

const sample = `
<Animated.Foo
  className="x"
/>
<Animated.Bar onPress={() => go()} testID="t" />
<BottomSheetBaz
  contentContainerClassName={\`a \${b}\`}
>
<Animated.Qux style={{ flex: 1 }}>
  <View className="inner" />
</Animated.Qux>`;
assert.deepEqual(stylableTags(sample), ["Animated.Foo", "BottomSheetBaz"], "scanner misreads the inline sample");

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "*.ts", "*.tsx"], {
  cwd: root,
  encoding: "utf8",
})
  .split("\n")
  .filter((file) => file && existsSync(new URL(file, root)));

const uses = files.flatMap((file) => stylableTags(readFileSync(new URL(file, root), "utf8")).map((name) => ({ file, name })));
assert.ok(uses.length >= 1, "the scan found no Animated.* / BottomSheet* tag with a class prop; the scanner is broken");

const unregistered = uses.filter(({ name }) => !registeredNames.has(name));
assert.deepEqual(
  unregistered,
  [],
  `${unregistered.map(({ file, name }) => `${file} <${name}>`).join(", ")} takes a class prop but is not registered in utils/webCssInterop.ts; NativeWind drops it on web`,
);

// AppTextInput renders BottomSheetTextInput through an alias (`<Input className>`) a tag scan can't see.
const appTextInput = readFileSync(new URL("components/ui/AppTextInput.tsx", root), "utf8");
assert.match(appTextInput, /\?\s*BottomSheetTextInput\s*:/, "AppTextInput no longer renders BottomSheetTextInput; revisit this guard");
assert.ok(
  webCalls.some(({ component }) => component === sheet.BottomSheetTextInput),
  "BottomSheetTextInput must be registered explicitly",
);

console.log(`web-css-interop-check: ok (${expected.length} components, ${uses.length} tagged uses covered)`);
