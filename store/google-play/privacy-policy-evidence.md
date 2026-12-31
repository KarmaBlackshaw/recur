# Evidence for privacy-policy.md

Internal trace behind `privacy-policy.md`. It is never published.

Every claim in `privacy-policy.md` traces to the code. Line numbers are for the repository at the time of writing.

| Claim | File:line |
| --- | --- |
| Bills table (name, category, amount, due day, recurrence, status, notes) | `db/schema.ts:30` |
| Categories table | `db/schema.ts:43` |
| Preferences table (key and value) | `db/schema.ts:48` |
| Monthly paid status per bill | `db/schema.ts:54` |
| Accounts table (type, rates, limit, statement and due day, colour, icon, logo, bank) | `db/schema.ts:279` |
| Transactions table (kind, amount, note, category, loan link) | `db/schema.ts:314` |
| Card bill amounts | `db/schema.ts:357` |
| Loans table (borrower, principal, date, interest, note) and photos column | `db/schema.ts:366`, `db/schema.ts:403` |
| Transfer templates table | `db/schema.ts:407` |
| Account logos copied into private storage | `utils/accountLogo/logoDir.ts:3`, `utils/accountLogo/saveAccountLogo.ts:8` |
| Loan photos copied into private storage | `utils/loanPhotos/loanPhotoDir.ts:3`, `utils/loanPhotos/saveLoanPhoto.ts:6` |
| Photos picked through the system image picker, no media permission | `utils/systemScreens.ts:43`, `app.json:32` |
| No camera or microphone permission (picker plugin options, both removed) | `app.json:52-56` |
| Settings name stored as a preference | `app/settings/profile.tsx:36` |
| Preferences a backup carries | `utils/backup.ts:42-49` |
| App lock preference keys | `constants/preferences.ts:10-11` |
| App lock and its prefs stay out of backups | `CLAUDE.md:62` |
| Backup export writes one file, then opens the share sheet | `utils/backup.ts:453-492`, `utils/systemScreens.ts:32` |
| Backup import reads a file you pick | `utils/backup.ts:499-503`, `utils/systemScreens.ts:24` |
| No network request, analytics, ads, crash reporting or account system | `docs/research/reports/h02-network-audit.md` (Conclusion, sections 1 to 3) |
| Internet permission is a prebuild default, plus a library | `docs/research/reports/h02-network-audit.md` (section 4) |
| Push-messaging library packaged, never started, no config file | `docs/research/reports/h02-network-audit.md` (section 2, expo-notifications row; section 3) |
| Play services and data transport libraries come in through the notifications library and stay dormant | `docs/research/reports/h02-network-audit.md` (section 3) |
| Web address in a hand-edited backup could load as an account logo | `docs/research/reports/h02-network-audit.md` (section 1, Images row), `utils/backup.ts:153-162` |
| Android Auto Backup allowed | `android/app/src/main/AndroidManifest.xml:19` (`allowBackup="true"`), `docs/research/reports/g-rebuild-manifest.md` line 45 |
| Settings Privacy policy row opens the fixed policy URL in the phone's browser through `Linking.openURL`, with no `canOpenURL` and no other network code | `app/settings.tsx:169-176` (handler), `app/settings.tsx:457-471` (row) |
| The policy URL is kept in one constant | `constants/privacyPolicy.ts:1` |
| The policy page is built from `privacy-policy.md` and deployed by a workflow that publishes only the two HTML files; this evidence file is never published | `scripts/build-privacy-policy-page.mjs`, `.github/workflows/privacy-policy-pages.yml` |
| Reminders are scheduled locally | `utils/notifications.ts:169` |
| Reminder shows bill name and amount | `utils/notifications.ts:92-105` |
| Notification permission asked after the first recurring bill or card with a due day | `CLAUDE.md:61` |
| Biometric prompt uses the phone's own screen lock | `context/AppLockContext.tsx:69` |
| App lock is optional, off by default | `CLAUDE.md:62` |
| Hidden in recents and screenshots blocked while app lock is on | `context/AppLockContext.tsx:195-200` |
| Haptic taps | `utils/haptics.ts:5,9` |
| Run-at-startup permission comes from the notifications library | `docs/research/reports/g-rebuild-manifest.md` row 8 |
| Vibrate permission comes from the haptics library | `docs/research/reports/g-rebuild-manifest.md` row 6 |
| Biometric and fingerprint permissions come from the local authentication library | `docs/research/reports/g-rebuild-manifest.md` rows 4, 5 |
| Notification permission | `docs/research/reports/g-rebuild-manifest.md` row 9 |
| Screen capture detection permission declared by library, app never listens | `docs/research/reports/g-rebuild-manifest.md` row 10, `context/AppLockContext.tsx:195-200` (only block and allow calls) |
| Read and write storage permissions capped at Android 12 and older, from the app template and the file-system library | `docs/research/reports/g-rebuild-manifest.md` rows 2, 7 (maxSdk 32) |
| Internet, network state, wake lock and messaging receive permissions | `docs/research/reports/g-rebuild-manifest.md` rows 1, 11, 12, 13 |
| Private broadcast permission added by androidx.core | `docs/research/reports/g-rebuild-manifest.md` row 14 |
| Draw over other apps comes from the default app template, never used | `docs/research/reports/g-rebuild-manifest.md` row 3 |
| Install referrer service permission from a library, no app code calls it | `docs/research/reports/g-rebuild-manifest.md` row 15, and no app-code match for `expo-application` or install referrer calls |
| 16 launcher badge permissions from the notifications library, app sets no badges | `docs/research/reports/g-rebuild-manifest.md` rows 16 to 31, and no app-code match for `setBadgeCount` |
| Camera, microphone, media images and advertising ID permissions absent | `docs/research/reports/g-rebuild-manifest.md` lines 5 and 41 |
| Shared text is read and parsed on the device | `app/+native-intent.tsx:11-16`, `utils/sms/parseTransactionSms.ts:159`, `utils/systemScreens.ts:37` |
| Widget list stored in private storage | `modules/upcoming-bills-widget/android/src/main/java/expo/modules/upcomingbillswidget/UpcomingBillsRow.kt:30-35` |
| Widget list rebuilt from the local database | `utils/widget/refreshUpcomingBillsWidget.ts:22-45` |
| Quick add widget opens a form | `QuickAddWidgetProvider.kt` under `modules/quick-add-widget/android/src/main/java/` |
| Database not separately encrypted | `db/schema.ts:24` (`openDatabaseAsync("recur.db")`, no encryption key or SQLCipher setting anywhere in `app.json`, `package.json` or `db/`) |
| Pay only marks a bill paid; Loans is a record, no payments | `docs/research/reports/h02-network-audit.md` section 2 (no payment or network code), `CLAUDE.md:60` (loan records) |
