// Notification permission: the "can I ask?" test is `canAskAgain`, never status "undetermined" (Android 13+ reports
// a fresh install as denied / canAskAgain true), and Settings never shows the switch ON beside the "off" banner.
// (d) runs the real maybeAskForReminders over every platform × permission shape, (a)-(c) pin the three pure utils,
// (e) pins the routing: one file reads the permission, and the save screens hand maybeAskForReminders the reschedule.
// Made-up data only.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";

// One stub state serves every case: each case resets it, then reads what the code under test wrote into it.
const reactNativeStub = `
export const Platform = { get OS() { return globalThis.__np.os; } };
export const Alert = {
  alert(title, message, buttons) {
    globalThis.__np.alerts.push({ title, message, buttons });
  },
};
`;
const notificationsStub = `
export async function getPermissionsAsync() {
  globalThis.__np.permissionReads += 1;
  return globalThis.__np.permission;
}
`;
const preferencesStub = `
export async function getPreference(key) {
  return globalThis.__np.prefs.get(key) ?? null;
}
export async function setPreference(key, value) {
  globalThis.__np.writes.push(key);
  globalThis.__np.prefs.set(key, value);
}
`;
const notificationsUtilStub = `
export async function requestPermissions() {
  globalThis.__np.requests += 1;
  return globalThis.__np.requestAnswer;
}
`;
const stubUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const stubs = {
  "react-native": reactNativeStub,
  "expo-notifications": notificationsStub,
  "@/db/preferences": preferencesStub,
  "@/utils/notifications": notificationsUtilStub,
};

const root = new URL("../", import.meta.url);
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(stubs, specifier)) {
      return { url: stubUrl(stubs[specifier]), shortCircuit: true };
    }
    if (specifier.startsWith("@/")) {
      return nextResolve(new URL(`${specifier.slice(2)}.ts`, root).href, context);
    }
    return nextResolve(specifier, context);
  },
});

const ASKED = "notificationsPermissionAsked";
const ENABLED = "notificationsEnabled";
const { maybeAskForReminders } = await import("../utils/reminderPermission.ts");

// The permission responses expo-notifications 58.1.8 returns (NotificationPermissionsModule.kt:129 maps
// "notifications not enabled" to denied even while Android 13+'s runtime permission is still undetermined).
const ANDROID_13_FRESH = { status: "denied", canAskAgain: true };
const ANDROID_13_REFUSED_ONCE = { status: "denied", canAskAgain: true };
const ANDROID_13_REFUSED_TWICE = { status: "denied", canAskAgain: false };
const ANDROID_13_ALLOWED = { status: "granted", canAskAgain: true };
const ANDROID_13_DISABLED_IN_SETTINGS = { status: "denied", canAskAgain: true };
const ANDROID_12_FRESH = { status: "granted", canAskAgain: true };
const ANDROID_12_DISABLED_IN_SETTINGS = { status: "denied", canAskAgain: false };
const IOS_FRESH = { status: "undetermined", canAskAgain: true };
const IOS_GRANTED = { status: "granted", canAskAgain: true };
const IOS_DENIED = { status: "denied", canAskAgain: false };
const WEB_DEFAULT = { status: "undetermined", canAskAgain: true };
const WEB_GRANTED = { status: "granted", canAskAgain: false };
const WEB_DENIED = { status: "denied", canAskAgain: false };

function resetStub({ os, permission, prefs = {}, requestAnswer = true }) {
  globalThis.__np = {
    os,
    permission,
    prefs: new Map(Object.entries(prefs)),
    writes: [],
    alerts: [],
    requests: 0,
    permissionReads: 0,
    requestAnswer,
  };
  return globalThis.__np;
}

// Calls maybeAskForReminders and counts onSettled; the stub's prefs carry over to a second call on the same state.
async function save(billName) {
  let settledCount = 0;
  await maybeAskForReminders(billName, () => {
    settledCount += 1;
  });
  return { settled: () => settledCount };
}

async function press(stub, index, buttonText) {
  const button = stub.alerts[index].buttons.find((candidate) => candidate.text === buttonText);
  assert.ok(button, `the alert has a "${buttonText}" button`);
  await button.onPress();
}

// (d) maybeAskForReminders, the real module over stubbed platform, permission and preferences.
{
  // Android 13+ fresh install: the first recurring bill prompts, whichever way it is answered.
  for (const { label, requestAnswer, pressed, enabled, requests } of [
    { label: "Turn on, allowed", requestAnswer: true, pressed: "Turn on", enabled: "true", requests: 1 },
    { label: "Turn on, Don't allow", requestAnswer: false, pressed: "Turn on", enabled: "false", requests: 1 },
    { label: "Not now", requestAnswer: true, pressed: "Not now", enabled: "false", requests: 0 },
  ]) {
    const stub = resetStub({ os: "android", permission: ANDROID_13_FRESH, requestAnswer });
    const first = await save("Rent");
    assert.equal(stub.alerts.length, 1, `Android 13+ fresh install must prompt once (${label})`);
    assert.equal(stub.alerts[0].title, "Get reminders?");
    assert.equal(stub.alerts[0].message, "Recur can remind you when Rent is due.");
    assert.deepEqual(
      stub.alerts[0].buttons.map((button) => button.text),
      ["Not now", "Turn on"],
    );
    assert.equal(stub.alerts[0].buttons[0].style, "cancel");
    assert.equal(first.settled(), 0, `onSettled waits for the answer (${label})`);
    await press(stub, 0, pressed);
    assert.equal(stub.requests, requests, `system prompt requests (${label})`);
    assert.equal(stub.prefs.get(ENABLED), enabled, `enabled after ${label}`);
    assert.equal(stub.prefs.get(ASKED), "v2", `asked after ${label}`);
    assert.equal(first.settled(), 1, `onSettled once after ${label}`);
    await save("Rent");
    assert.equal(stub.alerts.length, 1, `a second save must not ask again (${label})`);
  }

  // A credit card with a due day gets its own wording.
  {
    const stub = resetStub({ os: "android", permission: ANDROID_13_FRESH });
    await save("BPI card bill");
    assert.equal(stub.alerts[0].message, "Recur can remind you when BPI card bill is due.");
  }

  // An earlier Android 13+ build wrote asked "true" without asking: it prompts once more, then not again.
  {
    const stub = resetStub({ os: "android", permission: ANDROID_13_FRESH, prefs: { [ASKED]: "true" } });
    await save("Rent");
    assert.equal(stub.alerts.length, 1, "a legacy wrongly-recorded install must still get the prompt");
    await press(stub, 0, "Turn on");
    await save("Rent");
    assert.equal(stub.alerts.length, 1, "the legacy install is asked once only");
  }

  // An earlier build's "Not now" (or refusal) wrote enabled "false": never re-prompted.
  {
    const stub = resetStub({ os: "ios", permission: IOS_FRESH, prefs: { [ASKED]: "true", [ENABLED]: "false" } });
    await save("Rent");
    assert.equal(stub.alerts.length, 0, "a legacy Not now must not be asked again");
    assert.deepEqual(stub.writes, []);
  }

  // Android 12 and older has no prompt: nothing to ask, recorded as asked, the switch preference untouched.
  {
    const stub = resetStub({ os: "android", permission: ANDROID_12_FRESH });
    await save("Rent");
    assert.equal(stub.alerts.length, 0, "Android 12 has no prompt");
    assert.equal(stub.prefs.get(ASKED), "v2");
    assert.equal(stub.prefs.has(ENABLED), false, "enabled stays untouched");
  }

  // iPhone: fresh asks, a firm no stays recorded without a prompt.
  {
    const stub = resetStub({ os: "ios", permission: IOS_FRESH });
    await save("Rent");
    assert.equal(stub.alerts.length, 1, "iOS fresh install prompts");
  }
  {
    const stub = resetStub({ os: "ios", permission: IOS_DENIED });
    await save("Rent");
    assert.equal(stub.alerts.length, 0, "iOS denied cannot be asked");
    assert.equal(stub.prefs.get(ASKED), "v2");
  }

  // Web: nothing to ask, nothing written, permission never read.
  {
    const stub = resetStub({ os: "web", permission: WEB_DEFAULT });
    await save("Rent");
    assert.equal(stub.alerts.length, 0);
    assert.deepEqual(stub.writes, []);
    assert.equal(stub.permissionReads, 0);
  }
}

const { classifyNotificationPermission } = await import("../utils/notifications/classifyNotificationPermission.ts");
const { hasAskedNotificationPermission } = await import("../utils/notifications/hasAskedNotificationPermission.ts");
const { notificationSettingsState } = await import("../utils/notifications/notificationSettingsState.ts");
const { notificationToggleOutcome } = await import("../utils/notifications/notificationToggleOutcome.ts");
const { getNotificationPermissionState } = await import("../utils/notifications/getNotificationPermissionState.ts");

// (a) classifyNotificationPermission: every platform × state row.
for (const [label, response, expected] of [
  ["Android 13+ fresh", ANDROID_13_FRESH, "can-ask"],
  ["Android 13+ after the 1st refusal", ANDROID_13_REFUSED_ONCE, "can-ask"],
  ["Android 13+ after the 2nd refusal", ANDROID_13_REFUSED_TWICE, "blocked"],
  ["Android 13+ allowed", ANDROID_13_ALLOWED, "granted"],
  ["Android 13+ allowed then disabled in system Settings", ANDROID_13_DISABLED_IN_SETTINGS, "can-ask"],
  ["Android 12 fresh", ANDROID_12_FRESH, "granted"],
  ["Android 12 disabled in system Settings", ANDROID_12_DISABLED_IN_SETTINGS, "blocked"],
  ["iOS fresh", IOS_FRESH, "can-ask"],
  ["iOS granted", IOS_GRANTED, "granted"],
  ["iOS refused or disabled", IOS_DENIED, "blocked"],
  ["web default", WEB_DEFAULT, "can-ask"],
  ["web granted", WEB_GRANTED, "granted"],
  ["web denied", WEB_DENIED, "blocked"],
]) {
  assert.equal(classifyNotificationPermission(response), expected, label);
}
{
  resetStub({ os: "android", permission: ANDROID_13_REFUSED_TWICE });
  assert.equal(await getNotificationPermissionState(), "blocked", "getNotificationPermissionState classifies the read");
}

// (b) hasAskedNotificationPermission: the current marker, and an earlier build's asked "true" kept only once refused.
for (const [asked, enabled, expected] of [
  [null, null, false],
  [null, "false", false],
  ["v2", null, true],
  ["v2", "true", true],
  ["v2", "false", true],
  ["true", null, false],
  ["true", "false", true],
  ["true", "true", false],
]) {
  assert.equal(hasAskedNotificationPermission(asked, enabled), expected, `asked ${asked}, enabled ${enabled}`);
}

// (c) notificationSettingsState: never the switch on beside the banner, over every input.
const permissionStates = [null, "granted", "can-ask", "blocked"];
for (const isEnabled of [false, true]) {
  for (const permissionState of permissionStates) {
    for (const hasAsked of [false, true]) {
      for (const wasRefused of [false, true]) {
        const result = notificationSettingsState({ isEnabled, permissionState, hasAsked, wasRefused });
        const inputs = JSON.stringify({ isEnabled, permissionState, hasAsked, wasRefused });
        assert.ok(!(result.isSwitchOn && result.isBannerShown), `switch on and banner together for ${inputs}`);
        if (permissionState === null) {
          assert.deepEqual(result, { isSwitchOn: false, isBannerShown: false }, `loading reads off and hidden: ${inputs}`);
        }
        if (permissionState !== "granted") {
          assert.equal(result.isSwitchOn, false, `the switch is on without the permission: ${inputs}`);
        }
      }
    }
  }
}
for (const [label, permissionState, isEnabled, hasAsked, wasRefused, isSwitchOn, isBannerShown] of [
  ["Android 14 fresh", "can-ask", true, false, false, false, false],
  ["iOS fresh", "can-ask", true, false, false, false, false],
  ["Android 12 fresh", "granted", true, false, false, true, false],
  ["Android 12 disabled in system Settings", "blocked", true, false, false, false, true],
  ["legacy buggy build", "can-ask", true, false, false, false, false],
  ["allowed on save", "granted", true, true, false, true, false],
  ["refused on save, Android 14", "can-ask", false, true, false, false, false],
  ["refused on save, iOS", "blocked", false, true, false, false, false],
  ["refused in the Settings prompt (can ask again)", "can-ask", false, true, true, false, true],
  ["refused in the Settings prompt (blocked)", "blocked", false, true, true, false, true],
  ["toggled on while blocked", "blocked", true, true, false, false, true],
  ["returned from system Settings allowed", "granted", true, true, false, true, false],
  ["allowed then disabled in system Settings", "can-ask", true, true, false, false, true],
  ["loading", null, true, true, false, false, false],
]) {
  assert.deepEqual(
    notificationSettingsState({ isEnabled, permissionState, hasAsked, wasRefused }),
    { isSwitchOn, isBannerShown },
    label,
  );
}

// (c2) notificationToggleOutcome: what the Settings toggle stores, and the screen that outcome produces. The
// permission state after each answer is the one the system reports then.
for (const [label, isOn, answer, permissionState, expected, screen] of [
  ["OFF", false, null, "granted", { enabledPref: "false", isEnabled: false, wasRefused: false }, { isSwitchOn: false, isBannerShown: false }],
  ["OFF while blocked", false, null, "blocked", { enabledPref: "false", isEnabled: false, wasRefused: false }, { isSwitchOn: false, isBannerShown: false }],
  ["ON, allowed", true, "granted", "granted", { enabledPref: "true", isEnabled: true, wasRefused: false }, { isSwitchOn: true, isBannerShown: false }],
  ["ON while blocked", true, "blocked", "blocked", { enabledPref: "true", isEnabled: true, wasRefused: false }, { isSwitchOn: false, isBannerShown: true }],
  ["ON, refused (can ask again)", true, "refused", "can-ask", { enabledPref: "false", isEnabled: false, wasRefused: true }, { isSwitchOn: false, isBannerShown: true }],
  ["ON, refused (blocked after)", true, "refused", "blocked", { enabledPref: "false", isEnabled: false, wasRefused: true }, { isSwitchOn: false, isBannerShown: true }],
]) {
  const outcome = notificationToggleOutcome(isOn, answer);
  assert.deepEqual(outcome, expected, `toggle outcome: ${label}`);
  assert.deepEqual(
    notificationSettingsState({
      isEnabled: outcome.isEnabled,
      permissionState,
      hasAsked: isOn,
      wasRefused: outcome.wasRefused,
    }),
    screen,
    `screen after the toggle: ${label}`,
  );
}

// (e) Routing: one file reads the permission, none tests for "undetermined", and the save screens pass the reschedule.
const reader = "utils/notifications/getNotificationPermissionState.ts";
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "*.ts", "*.tsx"], {
  cwd: root,
  encoding: "utf8",
})
  .split("\n")
  .filter((file) => file && existsSync(new URL(file, root)));
const source = (file) => readFileSync(new URL(file, root), "utf8");

assert.ok(files.includes(reader), `${reader} is missing from the source files`);
assert.deepEqual(
  files.filter((file) => file !== reader && source(file).includes("getPermissionsAsync")),
  [],
  `read the permission through ${reader}, never getPermissionsAsync directly`,
);
assert.deepEqual(
  files.filter((file) => /["']undetermined["']/.test(source(file))),
  [],
  'status "undetermined" is not "can I ask?": Android 13+ fresh installs report denied; use canAskAgain via classifyNotificationPermission',
);
assert.deepEqual(
  files.filter((file) => source(file).includes("maybeAskForReminders(")).sort(),
  ["app/account/edit.tsx", "app/expense/add.tsx", "utils/reminderPermission.ts"],
  "maybeAskForReminders has two callers and its definition",
);
assert.ok(
  source("app/expense/add.tsx").includes("maybeAskForReminders(data.notes.trim() || data.category, rescheduleNotifications)"),
  "app/expense/add.tsx passes rescheduleNotifications to maybeAskForReminders",
);
assert.ok(
  source("app/account/edit.tsx").includes("maybeAskForReminders(`${input.name} bill`, expenses.rescheduleNotifications)"),
  "app/account/edit.tsx passes rescheduleNotifications to maybeAskForReminders",
);
// Imported and called: an import alone stays green when the call is renamed or removed.
const settingsSource = source("app/settings.tsx");
for (const [name, call] of [
  ["getNotificationPermissionState", /\bgetNotificationPermissionState\(\)/],
  ["notificationSettingsState", /\bnotificationSettingsState\(\{/],
  ["notificationToggleOutcome", /\bnotificationToggleOutcome\(/],
]) {
  assert.ok(
    new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from`).test(settingsSource),
    `app/settings.tsx imports ${name}`,
  );
  assert.ok(call.test(settingsSource), `app/settings.tsx calls ${name}`);
}

console.log("notification-permission-check: ok");
