const fs = require("node:fs");
const path = require("node:path");
const { withDangerousMod } = require("expo/config-plugins");

// expo-sharing reads `share_into_scheme` at runtime with `resources.getIdentifier(...)`, so the
// resource shrinker sees no reference and strips it from release builds; the shared intent then
// opens Home instead of the target screen. A keep file stops that without turning shrinking off.
// Named keep_share_into.xml because @expo/cli generates its own res/raw/keep.xml.
const KEEP_FILE = `<?xml version="1.0" encoding="utf-8"?>
<resources xmlns:tools="http://schemas.android.com/tools"
  tools:keep="@string/share_into_scheme" />
`;

module.exports = function withKeepShareIntoScheme(config) {
  return withDangerousMod(config, [
    "android",
    async (cfg) => {
      const rawDir = path.join(cfg.modRequest.platformProjectRoot, "app/src/main/res/raw");
      await fs.promises.mkdir(rawDir, { recursive: true });
      await fs.promises.writeFile(path.join(rawDir, "keep_share_into.xml"), KEEP_FILE);
      return cfg;
    },
  ]);
};
