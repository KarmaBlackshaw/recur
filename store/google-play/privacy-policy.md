# Privacy Policy: Recur - Bills & Expenses

Effective date: [EFFECTIVE_DATE]

## Who this covers

This policy covers the Android app Recur - Bills & Expenses. In this policy, "we" is the developer listed on Recur's Google Play page, and "you" is the person using the app.

Recur is a personal record keeper. You enter your recurring bills, accounts, cards and money you lent to people you know, and Recur adds it up for you. Pay only marks a bill as paid in Recur. Loans is a personal IOU record. No money moves through the app.

Questions about this policy: [CONTACT_EMAIL]

## What Recur stores and where

Everything you enter stays on your phone, in Recur's private storage. There is no sign-up and no Recur account.

Recur stores:

- **Bills:** name, category, amount (or none yet), due day, how often it repeats, the number of installment months and plan total if the bill is an installment plan, notes, and whether each month's bill is paid.
- **Categories:** the category names you use for expenses and income.
- **Accounts and cards:** name, type, bank name, colour, icon, interest and tax rates, credit limit, statement day, due day, reminder setting, and any logo you pick from your photos. Each card's monthly bill amount is stored too.
- **Transactions:** payments, card charges, income, transfers and loan entries, each with its amount, date, category and any note you write.
- **Loans:** the borrower's name, amount lent, date, interest terms, a note, and any photos you attach, such as a picture of an IOU or receipt.
- **Transfer templates:** saved transfers with their accounts, amounts, fees and notes.
- **Preferences:** the name you may set in Settings, your reminder time, whether reminders are on, how some screens are sorted or grouped, when you last made a backup, your app lock settings, and a few flags for things you have already seen or dismissed, such as a hint, the setup checklist or the backup reminder.

Photos you pick (loan photos and account logos) are copied into Recur's private storage. The original stays in your photo library.

Recur does not ask for a bank login and cannot read your bank accounts. Amounts and names exist only because you typed them in or shared a text into the app.

## What leaves the device

Recur's code makes no network request. It has no servers, no analytics, no ads, no crash reporting and no account system. We do not receive, collect or sell your data.

Data leaves your phone only through things you do or your phone does:

- **Backup export.** When you tap Export data in Settings, Recur writes one JSON file with your records, some of your preferences (not your app lock settings) and your photos, then opens Android's share sheet. You choose where it goes. Once it reaches another app, such as an email app or a cloud drive, that app's privacy policy applies. Importing a backup reads a file you pick and adds what is missing.
- **Spreadsheet export.** When you tap Export spreadsheet in Settings, pick a month, a year or all time, and tap Export CSV, Recur writes one CSV file, named like recur-spreadsheet-2027-01.csv, recur-spreadsheet-2027.csv or recur-spreadsheet-all-time.csv, then opens Android's share sheet. You choose where it goes. Once it reaches another app, such as an email app or a cloud drive, that app's privacy policy applies. The file has one row for each money movement in that period: bill and expense payments, card charges, card bill payments, income, interest and tax withheld, transfers and their fees, and loans you gave and their repayments. Each row has the date, the type, a description, the category, the account name, the amount with its sign, and the borrower's name or the other account. The description is a bill or expense's note if you wrote one, otherwise its name, with the month added for a recurring bill. For income, transfers, fees and loans you gave it is the note you wrote, else a plain label such as the category or the type. A card bill payment reads the card's name followed by "bill payment", and a repayment reads the borrower's name followed by "repaid". The file leaves out photos and logos, your preferences, app lock and reminder settings, and bank names, interest and tax rates, credit limits and due days.
- **Android Auto Backup.** Recur's app manifest allows Android's own device backup. If your device backup is on, Android may copy Recur's app data to your Google account. You control this in your phone's Android settings. We do not receive that copy.
- **This policy's web page.** When you tap Privacy policy in Settings, Recur asks your phone to open this policy's web page in your browser. Recur makes no network request and sends no data. Your browser and the page's host, GitHub Pages, handle that visit under their own privacy policies.

Two technical notes, for full disclosure:

- Recur's manifest declares the internet permission, which Android tooling adds to apps by default. Recur does not use it.
- A push-messaging library (Firebase Messaging) is packaged inside the notifications library Recur uses. Recur never starts it, has no setup file for it, and sends nothing through it. Recur's reminders are scheduled on your phone.

## Permissions and why

Recur asks for these permissions:

- **Notifications:** to show bill reminders. They are scheduled on your phone. A reminder shows the bill name and amount. Recur asks after you save your first recurring bill or credit card with a due day.
- **Biometric and fingerprint:** to lock the app with your phone's own screen lock, if you turn app lock on. Your phone checks your fingerprint, face, PIN or pattern. Recur never receives biometric data.
- **Run at startup:** added by the notifications library so reminders can be set again after your phone restarts.
- **Vibrate:** for small haptic taps when you use the app.
- **Screen capture detection (Android 14 and newer):** declared by the screen protection library. Recur does not listen for screenshots.
- **Storage on Android 12 and older:** read and write file access, limited by Android to version 12 and older. It is declared by the app's build template and the file-system library. Recur picks files and photos through Android's own pickers, which need no storage permission on newer versions.

Recur's release build also declares permissions that come from the tools and libraries it is built with. Recur's own code does not use them:

- **Internet, network state and wake lock:** see the notes above. Recur makes no network request.
- **Messaging receive permission:** for the dormant push-messaging library described above.
- **Draw over other apps:** added by the default app template. Recur never draws over other apps.
- **Install referrer service:** added by a library. Recur's code does not call it.
- **Launcher badge permissions** (16 of them, for phone makers' launchers): added by the notifications library. Recur does not set app badges.
- **Private broadcast permission:** added by a core Android library so that messages Recur sends to itself stay private to Recur.
- **Google Play services and data transport libraries:** these come in with the push-messaging library through the notifications library. They stay dormant, and Recur sends nothing through them.

Recur does not ask for camera, microphone, contacts, location, SMS or advertising ID permission.

## Shared text

You can share text into Recur from another app, such as a bank or e-wallet text message. Recur reads the text on your phone to fill in the amount, date and account on a new form. Nothing is sent anywhere. The text is not stored unless you save the form.

## App lock and screen protection

App lock is optional and off by default. When it is on, Recur asks for your phone's screen lock when you open it and when you come back after the time you chose. While it is on, Recur is hidden in the recent apps list and Android blocks screenshots of it.

## Widgets

Recur has two home screen widgets. Upcoming bills lists late and due bills, with their names and amounts, on your home screen. Anyone who can see your home screen can see them. The widget keeps a copy of that list in Recur's private storage. Quick add opens a new expense, income, transfer or loan form. You choose whether to add either widget.

## Retention and deletion

Recur keeps your data until you delete it. You can delete records in the app, clear Recur's storage in Android settings, or uninstall the app. We hold no copy of your data. Copies you exported, or that Android's device backup made, stay where they were sent until you delete them there. Recur also keeps copies in its own cache, which is part of its private storage: each backup file it has exported (Recur never deletes these), the latest spreadsheet file (Recur deletes the earlier ones when it writes a new one), a copy of each backup file you import, and a copy that the photo picker leaves of each photo you pick for a loan photo or an account logo (Recur never deletes these either). Clearing Recur's storage or cache in Android settings, or uninstalling the app, removes them.

## Security

Your data sits in Recur's private storage, protected by Android's app sandbox. Recur does not encrypt the database separately. Use your phone's screen lock, and turn on Recur's app lock if you want another check when the app opens. Keep backup and spreadsheet files somewhere you trust, because they are readable by anyone who has them.

## Children

Recur is not directed at children, and we do not knowingly collect anything from them. We collect nothing from anyone.

## Changes

If we change this policy, we will update the effective date above. A change that affects what Recur does with your data will come with a new version of the app.

## Contact

Questions or requests about this policy: [CONTACT_EMAIL]
