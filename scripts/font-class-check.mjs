import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const root = new URL("..", import.meta.url);
const arbitraryFont = /(?<![\w-])font-\[[^\]]+\]/;

assert.ok(arbitraryFont.test("font-['Quicksand_600SemiBold']"), "matcher misses font-['Quicksand_600SemiBold']");
assert.ok(!arbitraryFont.test("font-quicksand-semibold"), "matcher flags the named font-quicksand-semibold");
assert.ok(!arbitraryFont.test("my-font-[x]"), "matcher flags my-font-[x]");

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "*.ts", "*.tsx"], {
  cwd: root,
  encoding: "utf8",
})
  .split("\n")
  .filter((file) => file && existsSync(new URL(file, root)));

const offenders = files.filter((file) => arbitraryFont.test(readFileSync(new URL(file, root), "utf8")));

assert.deepEqual(
  offenders,
  [],
  `${offenders.join(", ")} uses an arbitrary font-[...] class; Tailwind turns "_" into spaces inside [...], so the font name matches no loaded font on web and native. Define a named font in tailwind.config.js instead`,
);

console.log("font-class-check: ok");
