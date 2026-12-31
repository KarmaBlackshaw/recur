import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  renderPrivacyPolicySite,
  writePrivacyPolicySite,
} from "./build-privacy-policy-page.mjs";
import { colors } from "../constants/theme.ts";

const builderPath = fileURLToPath(new URL("./build-privacy-policy-page.mjs", import.meta.url));
const sourcePath = fileURLToPath(new URL("../store/google-play/privacy-policy.md", import.meta.url));
const CANONICAL = "https://karmablackshaw.github.io/recur/privacy-policy/";
const EMAIL = "privacy@example.com";
const DATE = "2026-12-31";

const markdown = readFileSync(sourcePath, "utf8");
const tmp = mkdtempSync(join(tmpdir(), "privacy-policy-page-"));

function listFiles(dir) {
  return readdirSync(dir, { recursive: true })
    .filter((entry) => statSync(join(dir, entry)).isFile())
    .sort();
}

function runCli(outDir, env, cwd = tmp, script = builderPath) {
  return spawnSync(process.execPath, [script, outDir], {
    cwd,
    env: { PATH: process.env.PATH, ...env },
    encoding: "utf8",
  });
}

try {
  const site = renderPrivacyPolicySite({ markdown, contactEmail: EMAIL, effectiveDate: DATE });
  assert.deepEqual(Object.keys(site).sort(), ["index.html", "privacy-policy/index.html"]);
  const root = site["index.html"];
  const policy = site["privacy-policy/index.html"];

  assert.ok(!policy.includes("[CONTACT_EMAIL]") && !policy.includes("[EFFECTIVE_DATE]"));
  assert.ok(policy.includes(DATE));
  assert.ok(policy.includes(`href="mailto:${EMAIL}"`));

  assert.ok(root.startsWith("<!doctype html>"));
  assert.ok(root.includes('<meta http-equiv="refresh" content="0; url=./privacy-policy/">'));
  assert.ok(root.includes(`<link rel="canonical" href="${CANONICAL}">`));
  assert.ok(root.includes('<a href="./privacy-policy/">Privacy Policy</a>'));

  assert.ok(policy.startsWith("<!doctype html>"));
  assert.ok(policy.includes('<html lang="en">'));
  assert.ok(policy.includes('<meta charset="utf-8">'));
  assert.ok(policy.includes('<meta name="viewport" content="width=device-width, initial-scale=1">'));
  assert.ok(policy.includes(`<link rel="canonical" href="${CANONICAL}">`));
  assert.ok(policy.includes("<title>Privacy Policy: Recur - Bills &amp; Expenses</title>"));
  assert.equal(policy.split("<style>").length, 2);
  assert.ok(policy.includes("max-width:42rem"));
  assert.ok(policy.includes('<meta name="color-scheme" content="dark">'));
  assert.ok(policy.includes("color-scheme:dark"));
  assert.ok(policy.includes("overflow-wrap:anywhere"));
  for (const color of [
    colors.background,
    colors.text,
    colors.secondary,
    colors.textSecondary,
    colors.textMuted,
    colors.border,
  ]) {
    assert.ok(policy.includes(color), `policy is missing theme colour ${color}`);
  }

  for (const html of [root, policy]) {
    assert.ok(!html.includes("<script"));
    assert.ok(!/aria-|role=|sr-only/.test(html));
    const urls = html.match(/https?:\/\/[^\s"'<>)]+/g) ?? [];
    assert.deepEqual([...new Set(urls)], [CANONICAL]);
  }
  for (const tag of ["<h1>", "<h2>", "<ul>", "<li>", "<strong>"]) {
    assert.ok(policy.includes(tag), `policy is missing ${tag}`);
  }
  assert.ok(policy.includes("Bills &amp; Expenses"));

  const synthetic = renderPrivacyPolicySite({
    markdown: '# T\n\nEffective date: [EFFECTIVE_DATE]\n\n<b>x</b> & "q" [CONTACT_EMAIL]\n',
    contactEmail: EMAIL,
    effectiveDate: DATE,
  })["privacy-policy/index.html"];
  assert.ok(synthetic.includes("&lt;b&gt;x&lt;/b&gt; &amp; &quot;q&quot;"));
  assert.ok(!synthetic.includes("<b>x</b>"));

  const encoded = renderPrivacyPolicySite({
    markdown: "# T\n\n[EFFECTIVE_DATE] [CONTACT_EMAIL]\n",
    contactEmail: 'a"b+c@exa<mple.com',
    effectiveDate: "<d>",
  })["privacy-policy/index.html"];
  assert.ok(encoded.includes('href="mailto:a%22b%2Bc@exa%3Cmple.com"'));
  assert.ok(encoded.includes(">a&quot;b+c@exa&lt;mple.com</a>"));
  assert.ok(encoded.includes("&lt;d&gt;"));

  const noEmailOut = join(tmp, "no-email");
  const noDateOut = join(tmp, "no-date");
  const cliCases = [
    [noEmailOut, { PRIVACY_EFFECTIVE_DATE: DATE }],
    [noEmailOut, { PRIVACY_CONTACT_EMAIL: "   ", PRIVACY_EFFECTIVE_DATE: DATE }],
    [noDateOut, { PRIVACY_CONTACT_EMAIL: EMAIL }],
    [noDateOut, { PRIVACY_CONTACT_EMAIL: EMAIL, PRIVACY_EFFECTIVE_DATE: "   " }],
  ];
  for (const [outDir, env] of cliCases) {
    const result = runCli(outDir, env);
    assert.notEqual(result.status, 0);
    assert.ok(!existsSync(outDir));
    for (const output of [result.stderr, result.stdout]) {
      assert.ok(!output.includes(EMAIL) && !output.includes(DATE));
    }
  }

  const refusedSources = {
    "no-email-placeholder": markdown.split("[CONTACT_EMAIL]").join("contact"),
    "no-date-placeholder": markdown.split("[EFFECTIVE_DATE]").join("today"),
    "extra-placeholder": `${markdown}\n[OTHER_PLACEHOLDER]\n`,
  };
  const priorOut = join(tmp, "prior");
  writePrivacyPolicySite({ sourcePath, outDir: priorOut, contactEmail: EMAIL, effectiveDate: DATE });
  const priorFiles = listFiles(priorOut);
  const priorPolicy = readFileSync(join(priorOut, "privacy-policy", "index.html"), "utf8");
  const staleOut = join(tmp, "stale");
  mkdirSync(staleOut);
  writeFileSync(join(staleOut, "keep.txt"), "keep");
  for (const [name, source] of Object.entries(refusedSources)) {
    const refusedSource = join(tmp, `${name}.md`);
    writeFileSync(refusedSource, source);
    const outDir = join(tmp, name);
    assert.throws(() =>
      writePrivacyPolicySite({ sourcePath: refusedSource, outDir, contactEmail: EMAIL, effectiveDate: DATE }),
    );
    assert.ok(!existsSync(outDir));
    assert.throws(() =>
      writePrivacyPolicySite({
        sourcePath: refusedSource,
        outDir: priorOut,
        contactEmail: EMAIL,
        effectiveDate: DATE,
      }),
    );
    assert.deepEqual(listFiles(priorOut), priorFiles);
    assert.equal(readFileSync(join(priorOut, "privacy-policy", "index.html"), "utf8"), priorPolicy);
  }

  const refusedValues = {
    "email-placeholder": { contactEmail: "a[SOMETHING]@example.com", effectiveDate: DATE },
    "date-placeholder": { contactEmail: EMAIL, effectiveDate: "[SOMETHING]" },
    "email-space": { contactEmail: "pri vacy@example.com", effectiveDate: DATE },
    "date-newline": { contactEmail: EMAIL, effectiveDate: "2026-12-31\n[x]" },
    "date-newline-plain": { contactEmail: EMAIL, effectiveDate: "2026-12-31\nnext" },
    "email-control": { contactEmail: "privacy\u0007@example.com", effectiveDate: DATE },
    "email-no-at": { contactEmail: "privacy.example.com", effectiveDate: DATE },
  };
  for (const [name, values] of Object.entries(refusedValues)) {
    const outDir = join(tmp, name);
    assert.throws(() => writePrivacyPolicySite({ sourcePath, outDir, ...values }));
    assert.ok(!existsSync(outDir));
    assert.throws(() => writePrivacyPolicySite({ sourcePath, outDir: priorOut, ...values }));
    assert.deepEqual(listFiles(priorOut), priorFiles);
    assert.equal(readFileSync(join(priorOut, "privacy-policy", "index.html"), "utf8"), priorPolicy);
  }

  const unsafeRoot = join(tmp, "unsafe");
  const unsafeSource = join(unsafeRoot, "src", "policy.md");
  const unsafeSentinel = join(unsafeRoot, "sentinel.txt");
  const unsafeApp = join(unsafeRoot, "app", "a.tsx");
  mkdirSync(join(unsafeRoot, "src"), { recursive: true });
  mkdirSync(join(unsafeRoot, "app"));
  writeFileSync(unsafeSource, markdown);
  writeFileSync(unsafeSentinel, "keep");
  writeFileSync(unsafeApp, "keep");
  const unsafeTree = listFiles(unsafeRoot);
  const env = { PRIVACY_CONTACT_EMAIL: EMAIL, PRIVACY_EFFECTIVE_DATE: DATE };
  const unsafeOutDirs = [join(unsafeRoot, "src"), join(unsafeRoot, "app"), unsafeRoot, staleOut];
  for (const outDir of unsafeOutDirs) {
    assert.throws(() =>
      writePrivacyPolicySite({ sourcePath: unsafeSource, outDir, contactEmail: EMAIL, effectiveDate: DATE }),
    );
    const refused = runCli(outDir, env, unsafeRoot);
    assert.notEqual(refused.status, 0);
    assert.deepEqual(listFiles(unsafeRoot), unsafeTree);
    assert.equal(readFileSync(unsafeSource, "utf8"), markdown);
    assert.equal(readFileSync(unsafeSentinel, "utf8"), "keep");
    assert.equal(readFileSync(unsafeApp, "utf8"), "keep");
    assert.ok(!existsSync(join(outDir, "index.html")));
    assert.ok(!existsSync(join(outDir, "privacy-policy")));
  }
  assert.deepEqual(listFiles(staleOut), ["keep.txt"]);
  assert.equal(readFileSync(join(staleOut, "keep.txt"), "utf8"), "keep");

  const dotCwd = join(tmp, "dot-cwd");
  mkdirSync(dotCwd);
  writeFileSync(join(dotCwd, "keep.txt"), "keep");
  const dot = runCli(".", env, dotCwd);
  assert.notEqual(dot.status, 0);
  assert.deepEqual(listFiles(dotCwd), ["keep.txt"]);

  const cliOut = join(tmp, "cli");
  for (let run = 0; run < 2; run += 1) {
    const ok = runCli(cliOut, env);
    assert.equal(ok.status, 0, ok.stderr);
    assert.ok(!ok.stdout.includes(EMAIL) && !ok.stderr.includes(EMAIL));
    assert.deepEqual(listFiles(cliOut), ["index.html", join("privacy-policy", "index.html")]);
    assert.equal(readFileSync(join(cliOut, "privacy-policy", "index.html"), "utf8"), policy);
  }

  const rebuiltOut = join(tmp, "rebuilt");
  for (let run = 0; run < 2; run += 1) {
    writePrivacyPolicySite({ sourcePath, outDir: rebuiltOut, contactEmail: EMAIL, effectiveDate: DATE });
    assert.deepEqual(listFiles(rebuiltOut), ["index.html", join("privacy-policy", "index.html")]);
  }

  const linkedScripts = join(tmp, "linked-scripts");
  symlinkSync(dirname(builderPath), linkedScripts, "dir");
  const linkedOut = join(tmp, "linked-out");
  const linked = runCli(linkedOut, env, tmp, join(linkedScripts, "build-privacy-policy-page.mjs"));
  assert.equal(linked.status, 0, linked.stderr);
  assert.deepEqual(listFiles(linkedOut), ["index.html", join("privacy-policy", "index.html")]);

  const { PRIVACY_POLICY_URL } = await import("../constants/privacyPolicy.ts");
  assert.equal(PRIVACY_POLICY_URL, CANONICAL);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log("privacy-policy-page-check: ok");
