import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const SOURCE_PATH = join(repoRoot, "store/google-play/privacy-policy.md");
const DEFAULT_OUT_DIR = join(repoRoot, "dist/privacy-policy-site");
const CANONICAL_URL = "https://karmablackshaw.github.io/recur/privacy-policy/";

const EMAIL_PLACEHOLDER = "[CONTACT_EMAIL]";
const DATE_PLACEHOLDER = "[EFFECTIVE_DATE]";
const EMAIL_TOKEN = "\uE000email\uE001";
const DATE_TOKEN = "\uE000date\uE001";

const PLACEHOLDER_PATTERN = /\[[A-Z][A-Z0-9_]*\]/;
const CONTROL_PATTERN = /[\u0000-\u001F\u007F]/;
const WHITESPACE_PATTERN = /\s/;

const STYLE = `
*{box-sizing:border-box}
html{background:#161618;color-scheme:dark}
body{margin:0;background:#161618;color:rgba(255,255,255,0.65);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;line-height:1.6}
main{max-width:42rem;margin:0 auto;padding:2rem 1.25rem 4rem}
h1,h2,h3{color:#FFFFFF;line-height:1.25}
h1{font-size:1.75rem;margin:0 0 0.5rem}
h2{font-size:1.25rem;margin:2.5rem 0 0.75rem;padding-top:1.5rem;border-top:1px solid rgba(255,255,255,0.07)}
h3{font-size:1.05rem;margin:1.5rem 0 0.5rem}
p,ul{margin:0 0 1rem}
p,li{overflow-wrap:anywhere}
ul{padding-left:1.25rem}
li{margin-bottom:0.5rem}
strong{color:#FFFFFF;font-weight:600}
a{color:#818CF8}
.effective-date{color:rgba(255,255,255,0.5)}
::selection{background:#6366F1;color:#FFFFFF}
`;

const HTML_ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);
}

function requireValue(name, raw) {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (value === "") {
    throw new Error(`${name} is missing or blank`);
  }
  if (PLACEHOLDER_PATTERN.test(value)) {
    throw new Error(`${name} contains a bracketed placeholder`);
  }
  if (CONTROL_PATTERN.test(value)) {
    throw new Error(`${name} contains a control character or newline`);
  }
  return value;
}

function mailtoAnchor(email) {
  const at = email.lastIndexOf("@");
  if (at < 1 || at === email.length - 1) {
    throw new Error("PRIVACY_CONTACT_EMAIL must look like name@domain");
  }
  const address = `${encodeURIComponent(email.slice(0, at))}@${encodeURIComponent(email.slice(at + 1))}`;
  return `<a href="${escapeHtml(`mailto:${address}`)}">${escapeHtml(email)}</a>`;
}

function renderInline(text) {
  return escapeHtml(text).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
}

function fillTokens(html, dateHtml, emailHtml) {
  return html.split(DATE_TOKEN).join(dateHtml).split(EMAIL_TOKEN).join(emailHtml);
}

function renderBlocks(text) {
  const blocks = [];
  let paragraph = [];
  let items = [];
  let title = null;

  const flushParagraph = () => {
    if (paragraph.length === 0) {
      return;
    }
    const joined = paragraph.join(" ");
    const className = joined.includes(DATE_TOKEN) ? ' class="effective-date"' : "";
    blocks.push(`<p${className}>${renderInline(joined)}</p>`);
    paragraph = [];
  };

  const flushList = () => {
    if (items.length === 0) {
      return;
    }
    blocks.push(`<ul>${items.map((item) => `<li>${renderInline(item)}</li>`).join("")}</ul>`);
    items = [];
  };

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trimEnd();
    const heading = /^(#{1,3}) (.+)$/.exec(trimmed);
    const bullet = /^- (.+)$/.exec(trimmed);

    if (trimmed.trim() === "") {
      flushParagraph();
      flushList();
    } else if (heading) {
      flushParagraph();
      flushList();
      const level = heading[1].length;
      if (level === 1 && title === null) {
        title = heading[2];
      }
      blocks.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
    } else if (bullet) {
      flushParagraph();
      items.push(bullet[1]);
    } else {
      flushList();
      paragraph.push(trimmed.trim());
    }
  }
  flushParagraph();
  flushList();

  if (title === null) {
    throw new Error("Source markdown has no # heading");
  }
  return { body: blocks.join("\n"), title };
}

function renderRootPage() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="refresh" content="0; url=./privacy-policy/">
<link rel="canonical" href="${CANONICAL_URL}">
<title>Privacy Policy</title>
</head>
<body>
<p><a href="./privacy-policy/">Privacy Policy</a></p>
</body>
</html>
`;
}

function renderPolicyPage(title, body) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<link rel="canonical" href="${CANONICAL_URL}">
<title>${title}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>
`;
}

export function renderPrivacyPolicySite({ markdown, contactEmail, effectiveDate }) {
  const email = requireValue("PRIVACY_CONTACT_EMAIL", contactEmail);
  const date = requireValue("PRIVACY_EFFECTIVE_DATE", effectiveDate);
  if (WHITESPACE_PATTERN.test(email)) {
    throw new Error("PRIVACY_CONTACT_EMAIL contains whitespace");
  }
  if (!markdown.includes(EMAIL_PLACEHOLDER)) {
    throw new Error(`Source markdown has no ${EMAIL_PLACEHOLDER}`);
  }
  if (!markdown.includes(DATE_PLACEHOLDER)) {
    throw new Error(`Source markdown has no ${DATE_PLACEHOLDER}`);
  }

  const anchor = mailtoAnchor(email);
  const tokenized = markdown
    .split(EMAIL_PLACEHOLDER)
    .join(EMAIL_TOKEN)
    .split(DATE_PLACEHOLDER)
    .join(DATE_TOKEN);
  if (PLACEHOLDER_PATTERN.test(tokenized)) {
    throw new Error("Source markdown has an unfilled bracketed placeholder");
  }

  const { body, title } = renderBlocks(tokenized);
  const dateHtml = escapeHtml(date);
  const policyPage = renderPolicyPage(
    fillTokens(escapeHtml(title), dateHtml, escapeHtml(email)),
    fillTokens(body, dateHtml, anchor),
  );
  const rootPage = renderRootPage();

  if (PLACEHOLDER_PATTERN.test(policyPage) || PLACEHOLDER_PATTERN.test(rootPage)) {
    throw new Error("Rendered output has an unfilled bracketed placeholder");
  }
  return { "index.html": rootPage, "privacy-policy/index.html": policyPage };
}

const OUTPUT_ENTRIES = ["index.html", "privacy-policy"];

function assertOnlyOwnOutputs(outDir) {
  if (!existsSync(outDir)) {
    return;
  }
  if (readdirSync(outDir).some((entry) => !OUTPUT_ENTRIES.includes(entry))) {
    throw new Error(`Output directory ${outDir} is not empty and holds files this builder didn't write`);
  }
}

export function writePrivacyPolicySite({ sourcePath, outDir, contactEmail, effectiveDate }) {
  const markdown = readFileSync(sourcePath, "utf8");
  const files = renderPrivacyPolicySite({ markdown, contactEmail, effectiveDate });
  assertOnlyOwnOutputs(outDir);

  for (const entry of OUTPUT_ENTRIES) {
    rmSync(join(outDir, entry), { recursive: true, force: true });
  }
  for (const [relativePath, html] of Object.entries(files)) {
    const target = join(outDir, relativePath);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, html);
  }
  return Object.keys(files);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const { PRIVACY_CONTACT_EMAIL, PRIVACY_EFFECTIVE_DATE } = process.env;
  const outDir = process.argv[2] ? resolve(process.argv[2]) : DEFAULT_OUT_DIR;
  try {
    const written = writePrivacyPolicySite({
      sourcePath: SOURCE_PATH,
      outDir,
      contactEmail: PRIVACY_CONTACT_EMAIL,
      effectiveDate: PRIVACY_EFFECTIVE_DATE,
    });
    console.log(`privacy-policy-page: wrote ${written.length} files to ${outDir}`);
  } catch (error) {
    console.error(`privacy-policy-page: ${error instanceof Error ? error.message : "build failed"}`);
    process.exitCode = 1;
  }
}
