# Evidence for privacy-policy.md

Internal trace behind `privacy-policy.md`. It is never published.

Every claim in `privacy-policy.md` traces to the code. Line numbers are for the repository at commit aab0254 (staging, after #201), checked on 2027-01-01. Rows that cite `docs/research/reports/*` or `android/` point at gitignored internal reports and build output. Neither was on disk at that check, so those rows were carried over, not re-verified. `package.json` has no new dependency and `app.json` is unchanged since the policy was written.

| Claim | File:line |
| --- | --- |
| Bills table (name, category, amount, due day, recurrence, status, notes) | `db/schema.ts:40` |
| A bill that is an installment plan also stores its number of months and the plan total, and a backup carries both. Checked on the card-installments branch (after #206). The columns are added to the bills table by a migration (`installment_months` INTEGER, `installment_total` REAL, both empty when the bill is not a plan); both are read and written with the row and included in a backup's bill records; the backup parser keeps them. The spreadsheet export does not write them: no file under `utils/spreadsheetExport/` reads either field | `db/schema.ts:213-221`, `types.ts:42-43`, `db/expenses.ts:11-12` (`COLUMNS`), `db/expenses.ts:71-72`, `utils/backup.ts:174` (`getAllExpenses`), `utils/backup/rows/parseExpense.ts:42-43`, `utils/backup/rows/parseExpense.ts:67-68`, `utils/backup/rows/parseExpense.ts:90-91` |
| Categories table | `db/schema.ts:53` |
| Preferences table (key and value) | `db/schema.ts:58` |
| Monthly paid status per bill | `db/schema.ts:64` |
| Accounts table (type, rates, limit, statement and due day) and its colour, icon, logo and bank columns | `db/schema.ts:289`, `db/schema.ts:310-315` |
| Transactions table (kind, amount, note, category, loan link) | `db/schema.ts:324`, `db/schema.ts:342`, `db/schema.ts:345` |
| The `statement_aware` column on transactions is an on/off marker the app sets on a card balance adjustment (`isStatementAware: true`). It is derived from your own entry and holds no new personal data, so the policy's Transactions line needs no change | `db/schema.ts:355-356`, `context/AccountContext.tsx:371`, `utils/cardBills.ts:91` |
| Card bill amounts | `db/schema.ts:370` |
| Loans table (borrower, principal, date, interest, note) and photos column | `db/schema.ts:379`, `db/schema.ts:416-417` |
| Transfer templates table | `db/schema.ts:420` |
| Account logos copied into private storage | `utils/accountLogo/logoDir.ts:3`, `utils/accountLogo/saveAccountLogo.ts:8` |
| Loan photos copied into private storage | `utils/loanPhotos/loanPhotoDir.ts:3`, `utils/loanPhotos/saveLoanPhoto.ts:6` |
| Photos picked through the system image picker, no media permission | `utils/systemScreens.ts:52-53`, `app.json:32` |
| No camera or microphone permission (picker plugin options, both removed) | `app.json:51-57` |
| Settings name stored as a preference | `app/settings/profile.tsx:36` |
| Preferences a backup carries: name, reminder time, reminders on, home collapsed bands, accounts grouped by bank, borrower loan sort | `constants/backup.ts:5-13`, `utils/backup.ts:55-64` |
| App lock preference keys | `constants/preferences.ts:10-11` |
| App lock and its prefs stay out of backups, and so do the device flags (last backup time, backup reminder snooze, setup checklist, swipe hint, notification prompt asked) | `constants/preferences.ts:2-6`, `constants/preferences.ts:9-11`, `constants/backup.ts:5-13`, `CLAUDE.md:64` |
| Small flags for things you have seen or dismissed are stored as preferences (backup reminder snooze, setup checklist, swipe hint) | `constants/preferences.ts:3-5`, `components/BackupNudge.tsx`, `components/SetupChecklist.tsx`, `app/(tabs)/index.tsx` (the callers) |
| Settings row for the backup export is labelled "Export data" | `app/settings.tsx:317`, `app/settings.tsx:326` |
| Backup export writes one JSON file to the cache (`recur-backup-<date>.json`), then opens the share sheet | `utils/backup.ts:169-215` (file at `:205-207`, share at `:209-212`), `utils/systemScreens.ts:37-43` |
| Backup export reads records, the six preferences, logos and loan photos | `utils/backup.ts:174-202` |
| Earlier `recur-backup-*.json` cache files are deleted before the new one is written, so the latest one stays; the other delete in `utils/backup.ts` removes logos and photos written by a failed import | `utils/backup.ts:205-207`, `utils/backup/isBackupExportFile.ts:3-5`, `utils/cache/replaceCachedFile.ts:9-15`, `utils/cache/cacheFileSystem.ts:12`, `utils/backup.ts:160-162`, `utils/backup.ts:389` |
| Backup import reads a file you pick and adds what is missing (all or nothing, rows already here are kept, settings only fill gaps) | `utils/backup.ts:217-224`, `utils/backup.ts:376-381`, `utils/systemScreens.ts:33-35` |
| Importing copies the picked file into the cache, and Recur never deletes that copy | `utils/backup.ts:220-224` (`copyToCacheDirectory: true`), `node_modules/expo-document-picker/android/src/main/java/expo/modules/documentpicker/DocumentPickerModule.kt:84-85` (`context.cacheDir`, `DocumentPicker`), `utils/backup.ts:160-162` |
| The photo picker leaves a copy of each picked photo in the cache (a loan photo or an account logo), Recur copies it into private storage and never deletes the cache copy, so clearing storage or cache removes it. Checked against `expo-image-picker` 58.0.10 | `utils/systemScreens.ts:52-53` (`pickImage` calls `ImagePicker.launchImageLibraryAsync`), `components/loans/LoanPhotos.tsx:22` (loan photo call site), `components/accounts/CardStylePickers.tsx:110-115` (`CardLogoPicker` call site), `utils/loanPhotos/saveLoanPhoto.ts:6` (`copyAsync`, not a move), `utils/accountLogo/saveAccountLogo.ts:8` (`copyAsync`, not a move); the picker's cache write: `node_modules/expo-image-picker/android/src/main/java/expo/modules/imagepicker/MediaHandler.kt:43-44` (`cacheDirectory`) and `:56` (`createOutputFile(cacheDirectory, …)` for each picked image), `ImagePickerModule.kt:218` (the cropped logo output file), `ImagePickerUtils.kt:25-26` (`createOutputFile` writes under the cache folder), `ImagePickerConstants.kt:8` (`CACHE_DIR_NAME = "ImagePicker"`). The only `deleteAsync` calls in app code are `utils/backup.ts:161`, `utils/cache/cacheFileSystem.ts:12`, `utils/accountLogo/deleteAccountLogo.ts:5` and `utils/loanPhotos/deleteLoanPhotos.ts:5`, none of which touch the picker's cache folder |
| Settings row "Export spreadsheet" opens a sheet with Month, Year and All time tabs and an "Export CSV" button | `app/settings.tsx:366-381`, `components/settings/SpreadsheetExportContent.tsx:27-31`, `components/settings/SpreadsheetExportContent.tsx:137` |
| Spreadsheet export file name is `recur-spreadsheet-<YYYY-MM>`, `-<year>` or `-all-time` plus `.csv` | `constants/spreadsheetExport.ts:3-4`, `utils/spreadsheetExport/spreadsheetFileName.ts:5-18` |
| Spreadsheet is written to the cache, then opened in the share sheet; the user picks where it goes | `utils/spreadsheetExport/saveSpreadsheet.ts:13-18`, `utils/cache/cacheFileSystem.ts:5`, `utils/systemScreens.ts:37-43`, `constants/spreadsheetExport.ts:5` |
| Earlier `recur-spreadsheet-*.csv` cache files are deleted before the new one is written, so the latest one stays | `utils/spreadsheetExport/writeSpreadsheetFile.ts:5-7`, `utils/cache/replaceCachedFile.ts:9-15`, `utils/spreadsheetExport/isSpreadsheetExportFile.ts:3-5` |
| Nothing is written when the period has no rows | `utils/spreadsheetExport/planSpreadsheetExport.ts:6-8`, `components/settings/SpreadsheetExportContent.tsx:69-72` |
| One row per money movement in the period, from the paid, charged, income, transfer and loan activity plus fee rows; zero amounts dropped | `utils/spreadsheetExport/buildSpreadsheetRows.ts:18-26`, `utils/spreadsheetExport/entryRows.ts:11-28` |
| Row columns: date, type, description, category, account, signed amount, borrower or other account | `constants/spreadsheetExport.ts:8-16`, `utils/spreadsheetExport/spreadsheetCsv.ts:15-26`, `utils/spreadsheetExport/types.ts:21-30` |
| Row types: expense and card charge, card bill payment, income, interest, tax withheld, transfer, fee, loan out, loan repayment | `constants/spreadsheetExport.ts:18-29` |
| Bill or expense description is its note if it has one, else its name (a recurring bill ends with its month) | `utils/expenseHelpers.ts:8-10`, `utils/spreadsheetExport/expenseRows.ts:9`, `utils/spreadsheetExport/expenseRows.ts:18` |
| Income, transfer, fee and loan descriptions are the user's note, else a plain label: income falls back to its category, then "Income"; the others to "Transfer", "Fee" or "Loan" | `utils/spreadsheetExport/incomeRows.ts:10`, `utils/spreadsheetExport/transferRows.ts:12`, `utils/spreadsheetExport/feeRows.ts:29`, `utils/spreadsheetExport/loanOutRows.ts:9` |
| A card bill payment reads the card's name followed by "bill payment" | `utils/spreadsheetExport/billPaymentRows.ts:10` |
| A repayment reads the borrower's name followed by "repaid" | `utils/spreadsheetExport/repaymentRows.ts:10`, `utils/loans/repaidTitle.ts:1-3` |
| Interest and tax withheld rows carry amounts only, with fixed labels | `utils/spreadsheetExport/interestRows.ts:6-31` |
| The account column is the account's name; the last column is a borrower's name or the other account | `context/AccountContext.tsx:348-350`, `utils/spreadsheetExport/loanOutRows.ts:13`, `utils/spreadsheetExport/transferRows.ts:16`, `utils/spreadsheetExport/billPaymentRows.ts:14`, `utils/spreadsheetExport/feeRows.ts:33` |
| The spreadsheet leaves out photos, logos, preferences, app lock, reminder settings, bank names, rates, limits and due days: a row holds only the eight `TSpreadsheetRow` fields, and no row builder reads those account, loan or preference fields | `utils/spreadsheetExport/types.ts:21-30`, `utils/spreadsheetExport/expenseRows.ts`, `billPaymentRows.ts`, `incomeRows.ts`, `interestRows.ts`, `transferRows.ts`, `feeRows.ts`, `loanOutRows.ts`, `repaymentRows.ts` (same folder) |
| The file is plain UTF-8 text with a BOM, not encrypted | `utils/spreadsheetExport/spreadsheetCsv.ts:8-9`, `utils/spreadsheetExport/spreadsheetCsv.ts:28-31` |
| Importing a backup cannot bring a web address into an account logo: a new account's logo becomes the restored file name or nothing, and an account already here is not changed. The policy's earlier web-address paragraph is removed because of this | `utils/backup/applyRestoredLogos.ts:5-16`, `utils/backup.ts:270`, `utils/backup/selectLogosToRestore.ts:5-19`; an account already here is kept because the restore inserts it with `INSERT OR IGNORE`: `db/accounts.ts:163`, `utils/backup.ts:289-290` (the restore call) |
| No network request, analytics, ads, crash reporting or account system | `docs/research/reports/h02-network-audit.md` (Conclusion, sections 1 to 3) |
| Internet permission is a prebuild default, plus a library | `docs/research/reports/h02-network-audit.md` (section 4) |
| Push-messaging library packaged, never started, no config file | `docs/research/reports/h02-network-audit.md` (section 2, expo-notifications row; section 3) |
| Play services and data transport libraries come in through the notifications library and stay dormant | `docs/research/reports/h02-network-audit.md` (section 3) |
| Android Auto Backup allowed | `android/app/src/main/AndroidManifest.xml:19` (`allowBackup="true"`), `docs/research/reports/g-rebuild-manifest.md` line 45 |
| Settings Privacy policy row opens the fixed policy URL in the phone's browser through `Linking.openURL`, with no `canOpenURL` and no other network code | `app/settings.tsx:171-178` (handler), `app/settings.tsx:479-483` (row) |
| The policy URL is kept in one constant | `constants/privacyPolicy.ts:1` |
| The policy page is built from `privacy-policy.md` and deployed by a workflow that publishes only the two HTML files; this evidence file is never published | `scripts/build-privacy-policy-page.mjs`, `.github/workflows/privacy-policy-pages.yml` |
| Reminders are scheduled locally | `utils/notifications.ts:169` |
| Reminder shows bill name and amount | `utils/notifications.ts:92-105` |
| Notification permission asked after the first recurring bill or card with a due day | `CLAUDE.md:63`, `utils/reminderPermission.ts:7-20`, `utils/systemScreens.ts:56-58` |
| Biometric prompt uses the phone's own screen lock | `context/AppLockContext.tsx:62` |
| App lock is optional, off by default | `CLAUDE.md:64` |
| Hidden in recents and screenshots blocked while app lock is on | `context/AppLockContext.tsx:169-181` |
| Haptic taps | `utils/haptics.ts:5,9` |
| Run-at-startup permission comes from the notifications library | `docs/research/reports/g-rebuild-manifest.md` row 8 |
| Vibrate permission comes from the haptics library | `docs/research/reports/g-rebuild-manifest.md` row 6 |
| Biometric and fingerprint permissions come from the local authentication library | `docs/research/reports/g-rebuild-manifest.md` rows 4, 5 |
| Notification permission | `docs/research/reports/g-rebuild-manifest.md` row 9 |
| Screen capture detection permission declared by library, app never listens | `docs/research/reports/g-rebuild-manifest.md` row 10, `context/AppLockContext.tsx:169-181` (only block and allow calls) |
| Read and write storage permissions capped at Android 12 and older, from the app template and the file-system library | `docs/research/reports/g-rebuild-manifest.md` rows 2, 7 (maxSdk 32) |
| Internet, network state, wake lock and messaging receive permissions | `docs/research/reports/g-rebuild-manifest.md` rows 1, 11, 12, 13 |
| Private broadcast permission added by androidx.core | `docs/research/reports/g-rebuild-manifest.md` row 14 |
| Draw over other apps comes from the default app template, never used | `docs/research/reports/g-rebuild-manifest.md` row 3 |
| Install referrer service permission from a library, no app code calls it | `docs/research/reports/g-rebuild-manifest.md` row 15, and no app-code match for `expo-application` or install referrer calls |
| 16 launcher badge permissions from the notifications library, app sets no badges | `docs/research/reports/g-rebuild-manifest.md` rows 16 to 31, and no app-code match for `setBadgeCount` |
| Camera, microphone, media images and advertising ID permissions absent | `docs/research/reports/g-rebuild-manifest.md` lines 5 and 41 |
| Shared text is read and parsed on the device | `app/+native-intent.tsx:12-17`, `utils/sms/parseTransactionSms.ts:159`, `utils/systemScreens.ts:46-49` |
| Widget list stored in private storage | `modules/upcoming-bills-widget/android/src/main/java/expo/modules/upcomingbillswidget/UpcomingBillsRow.kt:29-35` |
| Widget list rebuilt from the local database | `utils/widget/refreshUpcomingBillsWidget.ts:23-45` |
| Quick add widget opens a form | `QuickAddWidgetProvider.kt` under `modules/quick-add-widget/android/src/main/java/` |
| Database not separately encrypted | `db/schema.ts:20` (`openDatabaseAsync("recur.db")`, no encryption key or SQLCipher setting anywhere in `app.json`, `package.json` or `db/`) |
| Pay only marks a bill paid; Loans is a record, no payments | `docs/research/reports/h02-network-audit.md` section 2 (no payment or network code), `CLAUDE.md:65` (loan records) |
