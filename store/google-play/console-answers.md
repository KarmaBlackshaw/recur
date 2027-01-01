# Play Console answers: Recur - Bills & Expenses

Draft answers for every App content form in Play Console, written for a newly created personal developer account. Each section gives the official Help page (read on 2026-12-31), what to select, the code or manifest evidence, and the owner's choice where Google's wording leaves the answer open. Where the live form wording differs from the quotes here, the live form wins. Answer from what the app does, then re-check this file before each new release.

Recur in one paragraph, for every form below: Recur records the user's own bills, accounts, credit-card statements, income and IOUs on the phone. It stores them in a local SQLite database and makes no network calls (`docs/research/reports/h02-network-audit.md`, Conclusion). There is no sign-in, server, analytics SDK or ads SDK (`package.json` dependencies). Money never moves through the app. "Pay" marks a bill paid and records the amount, date and the user's own account it was paid from (`components/ExpenseCard.tsx:115-120,150`, `components/PaySheet.tsx:113-125,164`).

h01 (policy research), h02 (network audit) and the run ledger cited below are this release's research notes under `docs/research/`, which is kept local and out of git (`.gitignore:16`). Every policy quote here was read on the live Help page or carried from h01's reading on the same day.

## 1. Account and testing gate

### Official source

https://support.google.com/googleplay/android-developer/answer/14151465 (read 2026-12-31):

> "Developers with personal accounts created after November 13, 2023, must run a closed test for their app with a minimum of 12 testers who have been opted in continuously for at least 14 days. When you meet these criteria, you can apply for production access on the Dashboard in Play Console to distribute your app on Google Play."

> "Internal testing is optional, but recommended as a starting point." "You can start a closed test after completing your app setup."

https://support.google.com/googleplay/android-developer/answer/9845334 (quoted in h01 §8i, read 2026-12-31):

> "Internal testing releases are available to up to 100 chosen testers." "Once you upload an artifact, the package name for that app is fixed and cannot be changed."

### Answer

- The account is a new personal account (D9), so production stays locked until a closed test has had at least 12 testers opted in for 14 days in a row.
- Order: internal testing first (up to 100 testers, no app setup needed), then a closed test once every App content form in this file is done, then apply for production on the Dashboard.
- Production access asks about the closed test, the app and its readiness. Keep notes from the closed test (what testers checked, what was fixed) to answer it.

### Evidence

- Submit profile targets the internal track as a draft: `eas.json:40-48` (`"track": "internal"`, `"releaseStatus": "draft"`).
- Package id is set in `app.json:31` and becomes permanent at the first upload.

### Ambiguity and the owner's choice

The 14 days count only while at least 12 testers stay opted in. Google's page does not say how the day count is shown in Console (h01 §8i). Recruit a few more than 12 so one tester leaving does not restart the count.

## 2. Organization-account rule

### Official source

https://support.google.com/googleplay/android-developer/answer/13634885 (read 2026-12-31):

> "You must choose an organization account if you provide any of the following services: Financial products and services, including banking, loans, stock trading, investment funds, cryptocurrency software wallets, and cryptocurrency exchanges."

> "To create a developer account for an organization, you must provide a D-U-N-S number."

### Answer

This is an open point for the owner. Recur's position, to use in any form or reviewer reply:

> Recur records the user's own bills, accounts and IOUs on their phone. It provides no banking, lending, payments or transfers of real money. It has no servers and no sign-in.

Options:

| Option | What it means | Trade-off |
|---|---|---|
| (a) Personal account, and "My app doesn't provide any financial features" in §3. **Recommended.** | Matches what the app does: it is a record-keeping tool, and the user's money is held and moved elsewhere. | Simplest and fastest. A reviewer could read "loans" in the listing as a loan service and ask for more. The reply is the position above plus §3's evidence. |
| (b) Personal account, and "Other" under Support services in §3 | Declares a financial feature to be safe. | Puts a financial feature on record for a personal account, which may invite document requests or the organization rule itself. It also describes the app less accurately than (a). |
| (c) Organization account | Avoids the question entirely. | Needs a D-U-N-S number and an organization to register, which delays the launch. Organization accounts are outside the 12-tester rule in §1, per answer/14151465's scope ("personal accounts created after November 13, 2023"). |

The owner decides. If the account is already created as personal, (c) means a second account.

### Evidence

- No network code is reachable in the release build (h02 Conclusion).
- No payment, banking or billing SDK in `package.json` dependencies.
- Loans are a record of money the user lent: `app/loan/add.tsx:74` ("Enter who you lent to"), `app/loan/pay.tsx:252` ("Record payment"), `readme.md:91-94`.

### Ambiguity and the owner's choice

Google's sentence names "loans" without saying whether a ledger of the user's own IOUs counts. The page gives no example of a personal record-keeping app. See the table above.

## 3. Financial features declaration

### Official source

https://support.google.com/googleplay/android-developer/answer/13849271 (read 2026-12-31):

> "Even developers with apps that do not offer any financial features must complete this form and certify that no financial features are offered through the app."

> "If their app(s) don't provide any financial features, developers must declare: My app doesn't provide any financial features"

The form's groups are Banking and loans, Payments and transfers, Purchase agreements, Trading and funds, and Support services (Credit monitoring and reporting, Financial advice, Insurance, Other). None of them names budgeting or expense tracking.

https://support.google.com/googleplay/android-developer/answer/9876821, Financial Services policy (read 2026-12-31):

> "Personal Loans: We define personal loans as lending money from one individual, organization, or entity to an individual consumer on a nonrecurring basis, not for the purpose of financing purchase of a fixed asset or education."

> "Personal loan apps, apps with the primary purpose of facilitating access to personal loans (for example, lead generators or facilitators) or lines of credit, accessory loan or credit apps (loan calculators, loan guides, etc.), and Earned Wage Access (EWA) apps are prohibited from accessing sensitive data, such as photos and contacts."

### Answer

Select **My app doesn't provide any financial features** (option (a) in §2). If the owner picks (b), select **Other** under Support services and describe the app with the Loans text below.

Loans, as Recur offers it (use this text verbatim in any description box or reviewer reply):

> Recur is a personal IOU tracker. The user records money they lent to people they know, the terms they agreed (including any interest) and repayments. Recur computes what is still owed for the user's own reference. Recur does not lend, originate, broker, collect, charge interest or process payments, and no money moves through the app.

### Evidence

- The loan form records who the user lent to, the amount, the date and the agreed interest: `app/loan/add.tsx:349` (Borrower), `:382` (Amount), `:432` (Lent on), `:444` (Interest), stored in the local `loans` table at `db/schema.ts:366-376`.
- "Existing loan" records a loan made before Recur, with no account touched: `app/loan/add.tsx:400-401` ("No account is debited").
- Repayments are recorded by the user: `app/loan/pay.tsx:252` ("Record payment"), `:321` ("Paid into", the user's own account).
- What is still owed is computed on the phone: `utils/loans/summarizeLoan.ts:25`.
- No network: h02 Conclusion. No payment SDK: `package.json` dependencies.
- Bill "Pay" only marks a bill paid: `components/ExpenseCard.tsx:150` calls `togglePaid` (`:115-120`); `components/PaySheet.tsx:164` titles the sheet "Pay", and its submit records amount, date and account locally (`:113-125`).

### Ambiguity and the owner's choice

1. **Is a ledger an "accessory loan app"?** The Financial Services policy names "accessory loan or credit apps (loan calculators, loan guides, etc.)" only in its sensitive-permission ban, and does not say whether an IOU ledger is one (h01 §8b). If Google treats Recur as one, the ban applies. The storage permissions that the prebuild template and libraries declare up to Android 12 are on that list. They are reported, left in place (D18), and listed in §10. Owner's choice: (i) leave them, accepting the risk only matters if Google classes Recur as a loan app (recommended for this upload); (ii) block them through `android.blockedPermissions` in `app.json` before the first upload, which removes the risk and needs a rebuild and a check on an Android 12 or older device.
2. **In-app wording.** The empty state on the Loans tab and the borrower screen says "Tap + to lend money" (`app/(tabs)/loans.tsx:43`, `app/loan/borrower.tsx:45-46`), and the interest help says "Charged each month on the amount you lent" (`app/loan/add.tsx:62-63`). Both describe the user's own actions, but a reviewer skimming screenshots could read them as the app lending or charging. Owner's choice: keep them (accurate in context), or reword them to "Tap + to record a loan" before the closed test (an app change, not part of this run).
3. **Philippine lending rules.** The policy's Philippines section is written for "financing and lending companies offering loans via Online Lending Platforms" (h01 §8b). Recur offers no loans, so it should not apply. Google does not address non-lenders either way.

## 4. Data safety

### Official source

https://support.google.com/googleplay/android-developer/answer/10787469 (read 2026-12-31):

> "'Collect' means transmitting data from your app off a user's device." It "includes user data transmitted off device from your app by libraries and/or SDKs used in your app".

> "On-device access/processing: User data accessed by your app that is only processed locally on the user's device and not sent off device does not need to be disclosed."

> "Even developers with apps that do not collect any user data must complete this form and provide a link to their privacy policy. In this case, the completed form and privacy policy can indicate that no user data is collected or shared."

> "Apps that are active on internal testing tracks are exempt from inclusion in the data safety section. Apps that are exclusively active on this track do not need to complete the Data safety form."

Sharing includes "On-device transfer to another app. Transferring user data from your app to another app directly on the device." One listed exemption is "User-initiated action or prominent disclosure and user consent. Transferring user data to a third party based on a specific user-initiated action, where the user reasonably expects the data to be shared".

From the same page's FAQ: "If the user chooses to upload their data directly to their own external drive or cloud storage account (such as Google Drive, Dropbox, or similar services) and this upload is governed by the external drive or cloud storage provider's terms of service and privacy policy, and your app never collects or accesses the data in question, then your app does not need to declare the collection of this data."

### Answer

- Does your app collect or share any of the required user data types? **No.**
- Data collected: none. Data shared: none.
- Privacy policy link: `https://karmablackshaw.github.io/recur/privacy-policy/` (served by GitHub Pages through `.github/workflows/privacy-policy-pages.yml` once Pages is enabled, §12 step 10).
- Not needed while the app is only on the internal track. Fill it before the closed test.

### Evidence

- Everything is stored on the phone: SQLite tables in `db/schema.ts` (`expenses` :40, `categories` :53, `prefs` :58, `expense_months` :64, `accounts` :289, `account_transactions` :324, `card_bills` :370, `loans` :379, `transfer_templates` :420); account logos in `utils/accountLogo/logoDir.ts:3`; loan photos in `utils/loanPhotos/loanPhotoDir.ts:3`.
- No Recur code makes a request (h02 Conclusion).
- Backup export writes a JSON file to the app cache and opens the Android share sheet; the user picks where it goes: `utils/backup.ts:169-215` (file `:205-207`, share `:209-212`). It deletes earlier `recur-backup-*.json` cache files first (`utils/cache/replaceCachedFile.ts:9-15`, `utils/backup/isBackupExportFile.ts:3-5`).
- Spreadsheet export (Settings → Export spreadsheet → Export CSV) writes one CSV file of the user's money movements for a month, a year or all time to the app cache, then opens the Android share sheet; the user picks where it goes: `utils/spreadsheetExport/saveSpreadsheet.ts:13-18`, `utils/cache/cacheFileSystem.ts:5`. It deletes earlier `recur-spreadsheet-*.csv` cache files first (`utils/spreadsheetExport/writeSpreadsheetFile.ts:5-7`, `utils/cache/replaceCachedFile.ts:9-15`). Its columns are in `constants/spreadsheetExport.ts:8-16`.
- Text the user shares into Recur (for example a bank SMS) is parsed on the phone: `app/+native-intent.tsx:12-17`, `utils/sms/parseTransactionSms.ts:159`.
- Reminders are local notifications: `utils/notifications.ts:169`.
- Firebase Messaging ships inside `expo-notifications` (`node_modules/expo-notifications/android/build.gradle:43`), but there is no `google-services` config, so no Firebase app is created and nothing is sent (h02 §2-3).
- Android Auto Backup is on: the merged manifest has `allowBackup="true"`, the Expo default (`@expo/config-plugins/build/android/AllowBackup.js:37`).

### Ambiguity and the owner's choice

1. **Backup export and spreadsheet export.** Google does not say whether a file the user hands to another app through the share sheet is "sharing" (h01 §8a). Recur has two such files: the JSON backup (Settings → Export data) and the CSV spreadsheet of money movements (Settings → Export spreadsheet). In both the user starts it, picks the target and expects the data to go there, which fits the user-initiated exemption and the FAQ on uploads to the user's own cloud storage. Answer No (recommended). The privacy policy describes both exports plainly either way.
2. **Android Auto Backup.** It is Android's own service, run under the user's Google account backup settings, and Recur's developer never receives the data. That is close to the cloud-storage FAQ above, but Google's page does not mention Auto Backup. Options:
   - Keep `allowBackup` on (D17 default, recommended): users keep restore from their Android device backup. Answer No and disclose it in the privacy policy.
   - Set `"allowBackup": false` under `android` in `app.json`: the question goes away, and users lose Android device-backup restore, keeping only Recur's own export. Needs a rebuild.
3. **Firebase in the bundle.** Google counts data sent by "libraries and/or SDKs". Nothing is sent (h02), so the answer stays No. h02 notes Play's SDK scanning may still see Firebase and Play services files in the AAB. If Play asks, reply with h02 §2-3: no `google-services` config, no Firebase app, no push token requested.

## 5. Content rating (IARC)

### Official source

https://support.google.com/googleplay/android-developer/answer/9859655 (read 2026-12-31):

> "You need to complete the content rating questionnaire for both your new and existing apps".

> Steps: "Review the information about the questionnaire and enter your email address. Your email address will be used for correspondence with International Age Rating Coalition (IARC)." "Select a category and click Next." "Complete the questionnaire."

> "Misrepresentation of your app's content may result in its removal or suspension."

The questionnaire's own questions are not on any official page that loaded: the Help page lists only the steps, and https://www.globalratings.com/how-iarc-works.aspx returned 404 on 2026-12-31. **[NOT VERIFIED THIS RUN]** for the question list. Match each answer below to the live question wording.

### Answer

- Email: `[CONTACT_EMAIL]`.
- Category: the non-game choice that fits a utility or productivity app. Pick it from the live list.
- Answers by topic:

| Topic | Answer | Evidence |
|---|---|---|
| Violence, blood, horror | No | A finance record app; no such content in `app/` |
| Sexual content or nudity | No | Same |
| Profanity or crude humour | No | Same |
| Drugs, alcohol, tobacco | No | Same |
| Gambling, real or simulated | No | Same |
| Users can talk to or share content with other users | No | No network code (h02 Conclusion); no chat or feed |
| Shares the user's location | No | No location code; see §10 for the permission list |
| Digital purchases or in-app purchases | No | No billing library in `package.json` |
| Unrestricted web access | No | `Linking` only opens system settings and the fixed privacy policy URL (`app/settings.tsx`, `constants/privacyPolicy.ts`). The app never opens arbitrary URLs or embeds a browser. |

Expected outcome: the lowest rating in each region. If the Summary shows anything higher, re-read the answer that raised it before submitting.

### Evidence

See the table. All data stays on the phone (§4).

### Ambiguity and the owner's choice

Only the wording. If a live question asks about content "users can share" and means the backup or spreadsheet export, answer No: each export is a file the user sends to their own chosen app, with no other Recur user on the other end.

## 6. Target audience and content

### Official source

https://support.google.com/googleplay/android-developer/answer/9867159 (read 2026-12-31):

> "Any apps that include children in their target audience must comply with Google Play's Families Policy Requirements."

> "If your app is only suitable or designed for an adult audience, you can enable the Restrict Minor Access feature to restrict minors from your app." "When this feature is enabled, users determined to be under 18 will not be able to search for, download or purchase the app." "To enable the Restrict Minor Access feature, select 18 and over as your app's only target age group. Then on the same screen, verify and check the box to restrict users that Google has determined to be minors from your app."

> "Ages 13-15 Note that this age group may be considered to include children in some locales." The page says the same of "Ages 16-17".

> "If your app is not primarily designed for children under 13 but your listing contains marketing elements that suggest otherwise (such as youthful animation or young characters in the graphic assets), Google Play may reject your app." (quoted in h01 §8d)

### Answer

- Target age group: **18 and over** only (D16, recommended).
- Restrict Minor Access: owner's choice (below).
- Appeals to children: No. The icon, feature graphic and screenshots show bills, accounts and peso amounts with no characters or cartoon art.

### Evidence

- The app covers credit-card statements, account balances and money lent (`readme.md:89-94`; `db/schema.ts:357,366`).
- No ads SDK, so the Families ads rules have nothing to apply to (§7).
- Store art: `store/google-play/icon-512.png`, `store/google-play/feature-graphic.png`, `store/google-play/screenshots/`.

### Ambiguity and the owner's choice

Google does not say which age group suits a finance utility.

- **18 and over (recommended):** keeps the app clear of the Families policy and fits credit cards and loans. Adults are the audience the app is written for.
- **16-17 plus 18 and over:** reaches older teens tracking allowance or school costs. Google says 16-17 "may be considered to include children in some locales", which can bring Families requirements.
- **Restrict Minor Access** (only with 18 and over): on means users Google judges to be under 18 cannot find or install Recur. Off keeps the app visible to them while still declaring adults as the audience. Recommended off for launch; nothing in the app is unsafe for a teen to see.

## 7. Ads

### Official source

https://support.google.com/googleplay/android-developer/answer/9859455, "Ads" (read 2026-12-31):

> "You must declare whether your app contains ads. This includes ads delivered through third-party ad software development kits (SDKs), display ads, native ads, or banner ads)."

> "House ads: Your app renders a small ad banner, interstitial ad, ad wall, or widget to promote your other apps."

> "Misrepresenting the presence of ads in your app is considered a violation of the Google Play policies and can result in the suspension of your app."

### Answer

**No, my app does not contain ads.**

### Evidence

- No ads SDK in `package.json` dependencies, and none found in any native build file (h02 §2, §3: the only Google services artifact is Firebase Messaging).
- The app promotes nothing of the developer's, so there are no house ads.
- No `AD_ID` permission in the final merged release manifest (confirmed in §10).

### Ambiguity and the owner's choice

None for this release. Adding any ads SDK later, or a banner for another app, makes the answer Yes.

## 8. Advertising ID

### Official source

https://support.google.com/googleplay/android-developer/answer/6048248 (read 2026-12-31):

> "Additionally, when apps update their target to Android 13 or above will need to declare a Google Play services normal permission in the manifest file as follows: `<uses-permission android:name="com.google.android.gms.permission.AD_ID"/>`"

> "Some SDKs, such as the Google Mobile Ads SDK (play-services-ads) may already declare this permission in the SDK's library manifest. If your app uses these SDKs as dependencies, the AD_ID permission from the SDK's library manifest will be merged with your app's main manifest by default".

### Answer

Does your app use advertising ID? **No.**

### Evidence

- Recur targets API 36 (ledger, Release readiness evidence), so any use of the ID would need the `AD_ID` permission. It is not declared, and no ads or analytics SDK is present to merge it in (h02 §2-3).
- §10 lists the final merged manifest and confirms `AD_ID` is absent.

### Ambiguity and the owner's choice

None. §10 confirms `AD_ID` is absent from the final merged manifest. If a later library merges `AD_ID` in, either block it with `android.blockedPermissions` or change this answer.

## 9. App access

### Official source

https://support.google.com/googleplay/android-developer/answer/9815348 now redirects to https://support.google.com/googleplay/android-developer/answer/9859455 ("Prepare your app for review"), where the section is called **Sign-in details** (read 2026-12-31):

> "If your entire app or parts of your app are restricted based on login credentials, sign in details, memberships, location, or other forms of authentication, you must provide all required details to enable access to your app."

https://support.google.com/googleplay/android-developer/answer/9214102, step 5 (read 2026-12-31):

> "If your app requires sign in, select All or some functionality is restricted and provide a valid test username or phone number, password, and any other instructions necessary for accessing the restricted app content." "Otherwise, select All functionality is available without special access to proceed without providing test credentials."

https://support.google.com/googleplay/android-developer/answer/15748846 (read 2026-12-31):

> "If your app requires users to set up their own password (for example, a PIN) to access in-app content, be sure to provide clear instructions."

### Answer

Select **All functionality is available without special access**.

### Evidence

- Recur has no sign-in, account or server (h02 Conclusion; no auth library in `package.json`).
- App lock is optional and off by default. It uses the phone's own screen lock, and Recur never sets or stores a password of its own (`CLAUDE.md:62`; `context/AppLockContext.tsx:69`, `LocalAuthentication.authenticateAsync`).
- With App lock on, Android marks the window secure, which blocks screenshots (`context/AppLockContext.tsx:195-200`). A reviewer who turns it on and records the screen will see black frames.

### Ambiguity and the owner's choice

Google does not say whether an optional, user-enabled lock counts as "other forms of authentication" (h01 §8f). The lock is off on a fresh install, so a reviewer reaches everything without it.

- **Recommended:** "All functionality is available without special access".
- **Optional extra:** if the form offers an "Any other instructions" box, add: "App lock (Settings > Security) is off by default and uses the device's own screen lock. Leave it off to review the app."

## 10. Permissions

### Official source

https://support.google.com/googleplay/android-developer/answer/16558241, "Permissions and APIs that Access Sensitive Information" (read 2026-12-31). The page opens with a notice that changes are coming (dates from January 2027), none of which touch a permission in the table below. It sets extra rules for "restricted permissions" and names these as needing a Play Console declaration or a default handler role: SMS and Call Log groups, location (fine and background), `QUERY_ALL_PACKAGES`, `MANAGE_EXTERNAL_STORAGE`, `READ_MEDIA_IMAGES` and `READ_MEDIA_VIDEO`, `REQUEST_INSTALL_PACKAGES`, the Accessibility API and body sensor permissions. Its only mention of `SYSTEM_ALERT_WINDOW` is as an example of a special permission that apps should send users to Settings to grant:

> "Direct users to the system settings page for approval of special permissions (for example, `SYSTEM_ALERT_WINDOW`)."

The page never mentions `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `POST_NOTIFICATIONS`, the biometric permissions, `VIBRATE`, `WAKE_LOCK`, `DETECT_SCREEN_CAPTURE` or the launcher badge permissions, so it neither requires nor excludes a form for them. It does not say "no declaration needed" for anything.

https://support.google.com/googleplay/android-developer/answer/9214102, "Declare permissions for your app" (read 2026-12-31):

> "If your app requests the use of high-risk or sensitive permissions (for example, SMS or Call Log), you may be required to complete the Permissions Declaration Form and receive approval from Google Play."

> "The Permissions Declaration Form is displayed during the release process if the app includes an app bundle that requests permissions for which a Permissions Declaration has not been provided to Google Play."

So Console decides at upload. If it asks for a form after the first upload, an alert appears under App content, and that alert overrides this table. The exact-alarm and full-screen-intent rules (h01 §8g) are not triggered, because neither permission is in the manifest.

### Answer

**No Permissions Declaration Form is expected.** None of the 31 permissions below is on the page's declaration list. Two rows (the legacy storage pair) carry a policy risk the page does not settle; see the owner's choice at the end.

### Evidence

The table lists every `<uses-permission>` in the final merged release manifest, 31 in all, with 0 `<uses-permission-sdk-23>`. It was generated from the rebuilt release build (prebuild `--clean`, `assembleRelease` and `bundleRelease`): `android/app/build/intermediates/merged_manifests/release/processReleaseManifest/AndroidManifest.xml`, with injectors read from `android/app/build/outputs/logs/manifest-merger-release-report.txt`. Both are build outputs under the gitignored `android/` folder, summarised in `docs/research/reports/g-rebuild-manifest.md`. The pre-fix APK showed 33 by `aapt2`; the two fewer are `CAMERA` and `RECORD_AUDIO`, which the image picker plugin adds by default and `app.json` now switches off (`microphonePermission` and `cameraPermission` false, `app.json:52-57`). `READ_MEDIA_IMAGES` is also absent, removed through `blockedPermissions` (`app.json:32`). Counting lines of the form `<uses-permission` in the file gives 35, because four commented-out launcher lines match too; parsing the XML gives 31.

"Used by Recur?" below is read from the app's own code. "Not called by app code" means a `grep -rnE` over `app components context utils db modules index.ts` found 0 hits for the pattern named in the row.

| Permission | Injected by | Used by Recur? | Declaration or block action |
|---|---|---|---|
| `android.permission.INTERNET` | App manifest (Expo template) and `expo-file-system` | No runtime use. The app makes no network call (h02 Conclusion, §4); the permission is a template default, and Firebase Messaging also needs it. | No form. Left in. |
| `android.permission.READ_EXTERNAL_STORAGE` (maxSdk 32) | App manifest (template, capped at 32) and `expo-file-system` | No. App files go to the app's own folders only: `utils/accountLogo/logoDir.ts:3`, `utils/loanPhotos/loanPhotoDir.ts:3`, `utils/backup.ts:170`, `utils/cache/cacheFileSystem.ts:5`. Photos come from the system picker (`utils/systemScreens.ts:52-53`, `components/loans/LoanPhotos.tsx:22`). Grep `PermissionsAndroid\|READ_EXTERNAL_STORAGE\|WRITE_EXTERNAL_STORAGE\|getExternalStorage\|MANAGE_EXTERNAL` found 0. | No form named on the page. Report only; see the owner's choice. |
| `android.permission.SYSTEM_ALERT_WINDOW` | App manifest, from the Expo prebuild template (`android/app/src/main/AndroidManifest.xml:7`); the debug manifest adds it too | No. Grep `SYSTEM_ALERT_WINDOW\|ACTION_MANAGE_OVERLAY\|canDrawOverlays` found 0. | No form named on the page. Report only (D18); see the owner's choice. |
| `android.permission.USE_BIOMETRIC` | `expo-local-authentication` 58.0.3 | Yes, app lock: `context/AppLockContext.tsx:69` (`authenticateAsync`), `:42` (`getEnrolledLevelAsync`). | None. |
| `android.permission.USE_FINGERPRINT` | `expo-local-authentication` 58.0.3 | Yes, the same app lock calls; the library declares this older fingerprint permission alongside `USE_BIOMETRIC` for older Android versions. | None. |
| `android.permission.VIBRATE` | `expo-haptics` 58.0.7 | Yes, haptic taps: `utils/haptics.ts:5,9`, called from `components/ui/SwipeableRow.tsx:101` and `context/PayFlowContext.tsx:60`. | None. |
| `android.permission.WRITE_EXTERNAL_STORAGE` (maxSdk 32) | App manifest (template, capped at 32) and `expo-file-system` | No, same evidence and grep as `READ_EXTERNAL_STORAGE`. | No form named on the page. Report only; see the owner's choice. |
| `android.permission.RECEIVE_BOOT_COMPLETED` | `expo-notifications` 58.1.8 | Indirectly. Recur schedules local bill reminders (`utils/notifications.ts:169`), and the library uses this permission to restore scheduled reminders after a reboot (library behaviour, not app code). Grep `RECEIVE_BOOT_COMPLETED\|BOOT_COMPLETED` in app code found 0. | None. |
| `android.permission.POST_NOTIFICATIONS` | `expo-notifications` 58.1.8 and `firebase-messaging` 25.0.1 | Yes, reminders. Asked at runtime with context: `utils/systemScreens.ts:47`, via `utils/notifications.ts:49`; status read at `utils/reminderPermission.ts:16` and `app/settings.tsx:84`. | No form named on the page. It reads as an ordinary runtime permission, but the page does not say so outright (h01 §8g). |
| `android.permission.DETECT_SCREEN_CAPTURE` | `expo-screen-capture` 58.0.6 | Not called by app code. Grep `addScreenshotListener` found 0. The app only blocks capture while App lock is on (`context/AppLockContext.tsx:195-200`, `preventScreenCaptureAsync`), which does not use this permission. | None. |
| `android.permission.ACCESS_NETWORK_STATE` | `firebase-messaging` 25.0.1 and `firebase-installations` 18.0.0 | Not called by app code. Grep `NetInfo\|ConnectivityManager` found 0. Firebase Messaging is dormant: no `google-services` config, so no `FirebaseApp` is created (h02 §2 and §3; inferred from the library, not observed at runtime). | None. |
| `android.permission.WAKE_LOCK` | `firebase-messaging` 25.0.1 and `play-services-cloud-messaging` 17.2.0 | Not called by app code. Grep `WakeLock\|PowerManager\|expo-keep-awake` found 0. Same dormant Firebase Messaging. | None. |
| `com.google.android.c2dm.permission.RECEIVE` | `firebase-messaging` 25.0.1 | Not called by app code. Grep `firebase\|FirebaseApp\|getDevicePushTokenAsync\|getExpoPushTokenAsync\|google-services` found 0. Same dormant Firebase Messaging. | None. |
| `com.erniejeash.recur.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` | `androidx.core` 1.18.0 | Not called by app code. Grep `registerReceiver\|DYNAMIC_RECEIVER` found 0. It is a permission the AndroidX library defines under the app's own package id, used to keep the app's internal broadcasts private. | None. |
| `com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE` | `com.android.installreferrer` 2.2, a dependency of `expo-application` (`node_modules/expo-application/android/build.gradle`) | Not called by app code. Grep `getInstallReferrerAsync\|installreferrer\|expo-application` found 0 (h02: install referrer not called). | None. |
| Launcher badge group, 16 permissions: `com.sec.android.provider.badge.permission.READ`, `com.sec.android.provider.badge.permission.WRITE`, `com.htc.launcher.permission.READ_SETTINGS`, `com.htc.launcher.permission.UPDATE_SHORTCUT`, `com.sonyericsson.home.permission.BROADCAST_BADGE`, `com.sonymobile.home.permission.PROVIDER_INSERT_BADGE`, `com.anddoes.launcher.permission.UPDATE_COUNT`, `com.majeur.launcher.permission.UPDATE_BADGE`, `com.huawei.android.launcher.permission.CHANGE_BADGE`, `com.huawei.android.launcher.permission.READ_SETTINGS`, `com.huawei.android.launcher.permission.WRITE_SETTINGS`, `android.permission.READ_APP_BADGE`, `com.oppo.launcher.permission.READ_SETTINGS`, `com.oppo.launcher.permission.WRITE_SETTINGS`, `me.everything.badger.permission.BADGE_COUNT_READ`, `me.everything.badger.permission.BADGE_COUNT_WRITE` | `me.leolin:ShortcutBadger` 1.1.22, a dependency of `expo-notifications` (`node_modules/expo-notifications/android/build.gradle`) | No. The app never sets an icon badge: notification handler has `shouldSetBadge: false` (`app/_layout.tsx:37`), and grep `setBadgeCount\|getBadgeCount\|ShortcutBadger` found 0. | No form named on the page. Vendor launcher permissions, left in. |

Counts, checked on 2026-12-31 by parsing the merged manifest XML:

- Permissions in the manifest: 31 `uses-permission`, 0 `uses-permission-sdk-23`.
- Permissions in this table: 15 single rows plus the 16 badge names in the last row, 31 in total, each name appearing once.
- Permissions the app's own code puts to work: 4 (`USE_BIOMETRIC`, `USE_FINGERPRINT`, `VIBRATE`, `POST_NOTIFICATIONS`), plus `RECEIVE_BOOT_COMPLETED` indirectly through the reminder library. The other 26 are template defaults or library additions the app does not call.

**Absent permissions.** Each of these is confirmed missing from the merged manifest by this command, which printed `0`:

```
grep -cE 'android:name="[^"]*(SMS|MMS|WAP_PUSH|CALL_LOG|PHONE|QUERY_ALL_PACKAGES|MANAGE_EXTERNAL_STORAGE|READ_MEDIA|EXACT_ALARM|FULL_SCREEN_INTENT|FOREGROUND_SERVICE|REQUEST_INSTALL_PACKAGES|LOCATION|CONTACTS|GET_ACCOUNTS|CAMERA|RECORD_AUDIO|AD_ID|BODY_SENSORS|ACTIVITY_RECOGNITION|ACCESSIBILITY)' android/app/build/intermediates/merged_manifests/release/processReleaseManifest/AndroidManifest.xml
```

That covers SMS and call log, `QUERY_ALL_PACKAGES`, `MANAGE_EXTERNAL_STORAGE`, `READ_MEDIA_*`, exact alarms, `USE_FULL_SCREEN_INTENT`, foreground services, `REQUEST_INSTALL_PACKAGES`, location, contacts, `CAMERA`, `RECORD_AUDIO`, `AD_ID`, body sensors and the Accessibility API. The pattern reads `android:name` so it also catches entries split across lines. Because none of the permissions the official pages tie to a declaration is present, no form is triggered by the manifest.

**Advertising ID.** `com.google.android.gms.permission.AD_ID` is absent, which settles the open check in §7 and §8: the Advertising ID answer stays **No** and needs no manifest change.

### Ambiguity and the owner's choice

**`READ_EXTERNAL_STORAGE` and `WRITE_EXTERNAL_STORAGE` (maxSdk 32).** The Permissions page does not name them, so no form is expected. The Financial Services policy (§3 above and h01 §8b) bars personal loan, loan calculator and earned wage access apps from "sensitive data, such as photos and contacts", and h01 lists these two among the barred permissions. Recur has a Loans tab for money the user lent, but it is not a lender or facilitator, and Google does not say whether an IOU tracker counts as an "accessory loan app". The permissions are capped at Android 12L and below, and the app never calls them. Options:
- **Ship as is (default, D18):** no form is expected, and nothing in app code uses the permissions.
- **Block them:** add `"android.permission.READ_EXTERNAL_STORAGE"` and `"android.permission.WRITE_EXTERNAL_STORAGE"` to `android.blockedPermissions` in `app.json`, then rebuild. App code only touches its own folders, so no change in behaviour is expected, but this has not been tested on a device.

**`SYSTEM_ALERT_WINDOW`.** It comes from the Expo template and the app never uses it. The page names no form for it and uses it only as a Settings-granted example. Reported only (D18). Fallback in one line: add `"android.permission.SYSTEM_ALERT_WINDOW"` to `android.blockedPermissions` in `app.json` (next to `READ_MEDIA_IMAGES`, line 32), and rebuild. Do the same for the storage pair if a reviewer objects to those.

**Everything else.** No decision needed. If Console shows a Permissions Declaration alert after the first upload, stop and re-check this table against that alert before answering.

## 11. Store settings

### Official source

https://support.google.com/googleplay/android-developer/answer/9876821, Financial Services policy (read 2026-12-31):

> "Apps that provide personal loans, including but not limited to apps which offer loans directly, lead generators, and those who connect consumers with third-party lenders, must have the App Category set to 'Finance'" (quoted in h01 §8b).

https://support.google.com/googleplay/android-developer/answer/9859455, "Privacy policy" (read 2026-12-31):

> "You must link to a privacy policy on your store listing and within your app, even if your app doesn't access personal or sensitive user data or target children."

> "It is hosted on an active, publicly accessible URL (starting with http:// or https://) with a valid SSL certificate." "It is displayed on a standard, non-editable webpage (not a PDF or downloadable file)."

### Answer

- **App name:** `Recur - Bills & Expenses` (24 characters, D7; source of truth `store/google-play/listing/app-name.txt`). The launcher name stays "Recur" (`app.json:3`).
- **App or game:** App.
- **Free or paid:** Free. There is no billing library in `package.json`.
- **Category:** Finance (recommended, D15). Alternative below.
- **Contact email:** `[CONTACT_EMAIL]`. The owner fills the real address in Console and in the privacy policy.
- **Privacy policy URL:** `https://karmablackshaw.github.io/recur/privacy-policy/`. It goes live once §12 step 10 is done (D14). `store/google-play/privacy-policy-evidence.md` is the internal trace behind each claim in the policy and is never published.
- **In-app privacy policy link:** built. Settings → About → Privacy policy opens that URL in the phone's browser (`app/settings.tsx`). It ships in the next build (D14, §12 step 11).

### Evidence

- Settings → About → Privacy policy opens the fixed policy URL with `Linking.openURL` and nothing else (`app/settings.tsx`, `constants/privacyPolicy.ts`). It is the only `Linking.openURL` call in `app/` and `components/`; the other `Linking` use opens system settings.
- The listing describes bills, accounts, credit cards and loans: `store/google-play/listing/full-description.txt`.

### Ambiguity and the owner's choice

Google requires Finance only for apps that provide personal loans, and Recur provides none. The category is the owner's call.

- **Finance (recommended):** matches what users search for and what the listing describes. A non-Finance category for an app full of money terms risks a misleading-metadata flag. Finance may draw a closer look under the Financial Services policy, which §2 and §3 already answer.
- **Productivity:** fits "bill reminders and records" and may draw less financial scrutiny. The risk is a reviewer deciding the category hides the app's financial content, and users looking in Finance won't find it.

## 12. First upload, in order

The owner's manual steps. Nothing here has been run by this branch. Every source below was read on 2026-12-31.

**Account**

1. **Create the developer account** as a personal account (D9) at https://play.google.com/console. You need a Google Account and "a payment method to pay the one-time registration fee". A personal account asks for a developer name, legal name, legal address, contact email and phone, and a developer email shown on Google Play (https://support.google.com/googleplay/android-developer/answer/13628312). If the owner picks option (c) in §2, create an organization account with a D-U-N-S number instead.
2. **Verify your identity.** Google takes the legal name and address from the Google payments profile linked to the account, and "To publish apps on Google Play, you must verify these identity details". For a personal account whose payments profile is not yet verified, Play Console asks for an "Official government identity document". The contact email, contact phone and developer email are each verified with a one-time code (https://support.google.com/googleplay/android-developer/answer/10841920).
3. **Verify an Android device.** "Developers with new personal accounts will be required to verify that they have access to a real Android mobile device using the Play Console mobile app before they can make their app available on Google Play." On the Play Console Home page, open the task "Verify that you have access to an Android mobile device", scan the QR code, sign in to the Play Console mobile app as the account owner and tap Verify. Any non-rooted physical Android phone on Android 10 or later works (https://support.google.com/googleplay/android-developer/answer/14316361). Google lists identity and device verification as prerequisites for verifying the contact phone number (answer/10841920).

**App and first release**

4. **Create the app** in Play Console: Create app, name `Recur - Bills & Expenses`, default language, App, Free (https://docs.expo.dev/submit/android-manual/).
5. **Build the release bundle:** `eas build -p android --profile production`. The profile builds an app bundle and EAS sets the version code (`eas.json:30-37`, `eas.json:4` `"appVersionSource": "remote"`). On the first run EAS offers to generate the Android keystore and stores it on Expo's servers (https://docs.expo.dev/app-signing/managed-credentials/). Let it. That keystore holds the **upload key** (step 7).

   **Check before step 6: the package id.** The bundle's package id is `com.erniejeash.recur` (`app.json:31`). It is a machine id, and users see it only in the Play Store web address. "Once you upload an artifact, the package name for that app is fixed and cannot be changed" (answer/9845334, §1). If any other id is wanted, change `app.json` and rebuild now. After step 6 the only way to change it is a new app listing.

6. **Upload the first release by hand** in Play Console, following Expo's manual guide (https://docs.expo.dev/submit/android-manual/): Dashboard > View tasks under Start testing now > Internal testing > Testers > Create email list (up to 100 testers) > Save > Create new release > on the App integrity screen pick "Choose signing key" > "Google-generated key" > Upload the `.aab` downloaded from the EAS build page > Next > Save and publish. Then share the tester link from Testers > Copy link.

   This route is a choice. Expo's docs say "A manual upload is optional" and that `eas submit` "can create your app's first release directly and by default on the internal testing track" (https://docs.expo.dev/submit/android/). The manual upload is the recommended route here because it puts the signing choice in front of the owner (step 7) and does not depend on the service account in step 8 working on day one. The alternative is to do step 8 first, then run step 9's `eas submit` for the first release too. `eas.json:45` already sets `"releaseStatus": "draft"`, the status non-official reports say Google's API requires for a never-published app (h01 §9).

7. **Play App Signing: know which key is which.** The first upload enrols Recur in Play App Signing. "By default, when you upload your app bundle, your app is automatically enrolled in quantum-ready, hybrid signing with Google-generated keys" (https://support.google.com/googleplay/android-developer/answer/9842756). There are two keys:
   - The **app signing key** signs what users install. Google holds it. "This key cannot be reset if you manage it yourself and lose it." So keep Google's generated key and never switch to a key you supply yourself. Then it is never in your hands to lose.
   - The **upload key** signs each `.aab` you upload. EAS holds it (step 5). If it is lost or leaked, "Google can reset it for you". Download a backup copy with `eas credentials` and keep it outside the repo.

   The access the owner must never lose is the Google Account that owns the Play Console account and the Expo account that holds the upload key.

**Uploads after the first**

8. **Set up the service account for `eas submit`**, in this order (https://expo.fyi/creating-google-service-account). Expo's submit page (https://docs.expo.dev/submit/android/) does not list these steps itself. It sends readers to this guide through its "Creating a Google Service Account key" link.
   1. In Google Cloud Console, create a project if you have none.
   2. IAM & Admin > Service Accounts > Create Service Account. Copy its email.
   3. Manage keys > Create new key > JSON. Save the file as `./google-play-service-account.json` in the repo root. It is gitignored (`.gitignore:23-24`). Never commit it, paste it anywhere or share it.
   4. Open the Google Play Android Developer API (https://console.cloud.google.com/apis/library/androidpublisher.googleapis.com) and click Enable.
   5. In Play Console, Users and permissions > Invite new users > the service account email. On App permissions, select Recur. Grant: View app information (read-only); Edit and delete draft apps; Release to production, exclude devices, and use Play App Signing; Release apps to testing tracks; Manage testing tracks and edit tester lists; Manage store presence. Admin is not needed.

   `eas.json:43` points `eas submit` at the local key file. Expo's alternative is to upload the key to the Expo dashboard instead (https://docs.expo.dev/submit/android/).
9. **Submit each later build:** `eas build -p android --profile production`, then `eas submit -p android --profile production --latest`. It uploads to the internal track as a draft (`eas.json:40-48`). Open the draft release on the Internal testing track in Play Console and roll it out.

**Before the closed test**

10. **Publish the privacy policy.** In the GitHub repo, Settings → Pages: set Source to "GitHub Actions". Settings → Secrets and variables → Actions: add the secret `PRIVACY_CONTACT_EMAIL` and the variable `PRIVACY_EFFECTIVE_DATE` (for example 2027-01-15). Run the "Privacy policy pages" workflow (Actions → Run workflow), or push a policy change to `staging`. Open https://karmablackshaw.github.io/recur/privacy-policy/ and check the email and date show. Paste that URL in App content > Privacy policy (§11). The placeholders `[CONTACT_EMAIL]` and `[EFFECTIVE_DATE]` stay in git. `scripts/build-privacy-policy-page.mjs` fills them at build time and the workflow (`.github/workflows/privacy-policy-pages.yml`) publishes only the policy page, never `store/google-play/privacy-policy-evidence.md` (D14).
11. **Check the in-app privacy policy link.** It is already built: Settings → About → Privacy policy (`app/settings.tsx`). It ships with the next build through steps 5 and 9 (D24). Google requires the link "within your app" (§11), so check it opens the URL from step 10 before the closed test. The internal upload in step 6 can go ahead without it.
12. **Run the closed test.** First finish app setup: the store listing (`store/google-play/listing/`), the graphics in `store/google-play/`, and every App content form in §2 to §11. Then start a closed test on the build from step 11 and keep at least 12 testers opted in for 14 days in a row (§1).
13. **Apply for production** on the Dashboard and answer the questions about the closed test.

Open choices for the owner, decided before step 12:

| Choice | Recommended | Where |
|---|---|---|
| Account route and Financial features answer | (a) personal account, "My app doesn't provide any financial features" | §2, §3 |
| First release route | Manual upload in Play Console; `eas submit` from the second build on | §12 step 6 |
| App signing key | Keep Google's generated key | §12 step 7 |
| Legacy storage permissions on Android 12 and older | Leave them (D18) | §3, §10 |
| Loans empty-state wording "Tap + to lend money" | Keep, or reword before the closed test | §3 |
| `allowBackup` | Keep on (D17) | §4 |
| Category | Finance (D15) | §11 |
| Target audience | 18 and over only (D16); Restrict Minor Access off | §6 |
| Feature graphic and screenshots | Already made in `store/google-play/`; owner reviews before upload | §12 step 12 |
