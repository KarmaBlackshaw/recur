import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SCRIPTS_DIR = new URL(".", import.meta.url);
const CHECK_SUFFIX = "-check.mjs";

const checks = readdirSync(SCRIPTS_DIR)
  .filter((name) => name.endsWith(CHECK_SUFFIX))
  .sort();

if (checks.length === 0) {
  console.error(`No *${CHECK_SUFFIX} scripts found in ${fileURLToPath(SCRIPTS_DIR)}`);
  process.exit(1);
}

const describeFailure = ({ error, signal, status }) => {
  if (error) {
    return `failed to start: ${error.message}`;
  }
  if (signal) {
    return `killed by ${signal}`;
  }
  return `exit code ${status}`;
};

const failures = [];

for (const name of checks) {
  console.log(`\n=== ${name} ===`);
  const result = spawnSync(process.execPath, [fileURLToPath(new URL(name, SCRIPTS_DIR))], {
    stdio: "inherit",
  });
  if (result.error || result.signal || result.status !== 0) {
    failures.push({ name, reason: describeFailure(result) });
  }
}

console.log(`\n${checks.length - failures.length}/${checks.length} checks passed`);

if (failures.length > 0) {
  console.error("Failed checks:");
  for (const { name, reason } of failures) {
    console.error(`  ${name} (${reason})`);
  }
  process.exit(1);
}
