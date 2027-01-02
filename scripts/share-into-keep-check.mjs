import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { compileModsAsync } from "expo/config-plugins";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const require = createRequire(import.meta.url);

const PLUGIN = "./plugins/withKeepShareIntoScheme";
const KEPT_STRING = "@string/share_into_scheme";

const { expo } = JSON.parse(read("app.json"));
const pluginOptions = (name) => {
  const entry = expo.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === name);
  assert.ok(entry, `app.json: plugins must list "${name}" with options`);
  return entry[1];
};

assert.equal(pluginOptions("expo-sharing").android?.enabled, true, "app.json: expo-sharing android.enabled must be true, it is what writes share_into_scheme");
assert.equal(
  pluginOptions("expo-build-properties").android?.enableShrinkResourcesInReleaseBuilds,
  true,
  "app.json: enableShrinkResourcesInReleaseBuilds must stay true, the keep file is what protects share_into_scheme from it",
);
assert.ok([expo.scheme].flat().includes("recur"), 'app.json "scheme" must include "recur", it is the value share_into_scheme holds');
assert.ok(expo.plugins.includes(PLUGIN), `app.json: plugins must include "${PLUGIN}"`);

const shareIntoUtilsPath = "node_modules/expo-sharing/android/src/main/java/expo/modules/sharing/ShareIntoUtils.kt";
assert.ok(
  read(shareIntoUtilsPath).includes('getIdentifier("share_into_scheme", "string"'),
  `${shareIntoUtilsPath}: no longer looks up share_into_scheme by name, update the kept resource`,
);

const withKeepShareIntoScheme = require(fileURLToPath(new URL(PLUGIN, root)));

const prebuildAndroid = async (projectRoot) => {
  await compileModsAsync(withKeepShareIntoScheme({ name: "recur", slug: "recur" }), {
    projectRoot,
    platforms: ["android"],
    assertMissingModProviders: false,
  });
};

const dir = await mkdtemp(join(tmpdir(), "share-into-keep-"));
try {
  await mkdir(join(dir, "android"));
  const rawDir = join(dir, "android/app/src/main/res/raw");
  const keepFile = join(rawDir, "keep_share_into.xml");

  await prebuildAndroid(dir);
  assert.ok(existsSync(keepFile), "plugin must write android/app/src/main/res/raw/keep_share_into.xml");
  assert.ok(!existsSync(join(rawDir, "keep.xml")), "plugin must not write raw/keep.xml, @expo/cli generates that file");

  const first = await readFile(keepFile, "utf8");
  assert.ok(first.includes('xmlns:tools="http://schemas.android.com/tools"'), "keep file must declare the tools namespace");
  const keepList = first.match(/tools:keep="([^"]*)"/)?.[1];
  assert.ok(keepList, "keep file must carry a tools:keep attribute");
  assert.ok(
    keepList.split(",").map((item) => item.trim()).includes(KEPT_STRING),
    `tools:keep must list ${KEPT_STRING}, got "${keepList}"`,
  );

  await prebuildAndroid(dir);
  assert.equal(await readFile(keepFile, "utf8"), first, "a second prebuild must leave keep_share_into.xml byte-identical");
} finally {
  await rm(dir, { recursive: true, force: true });
}

console.log("share-into keep check passed: share_into_scheme is kept from resource shrinking");
