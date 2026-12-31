# Google Play store assets

What the Play Console listing for Recur needs, and how each file was made. The app's store name is `Recur - Bills & Expenses`. The upload steps are in `console-answers.md` §12.

## Files

| File | What it is | How it is made or used |
|---|---|---|
| `console-answers.md` | Answers to each Play Console form for a new personal developer account, one section per form. §12 is the first upload, in order. | Read in Play Console. The owner's choices are in §2, §4, §6 and §11. |
| `privacy-policy.md` | Privacy policy text. Has `[CONTACT_EMAIL]` and `[EFFECTIVE_DATE]` placeholders, filled at build time by `scripts/build-privacy-policy-page.mjs` and published by `.github/workflows/privacy-policy-pages.yml` to https://karmablackshaw.github.io/recur/privacy-policy/. | One-time setup in `console-answers.md` §12 step 10, then paste the URL into App content. |
| `privacy-policy-evidence.md` | Evidence table: each claim in `privacy-policy.md` with its file and line in the code. | Internal trace. It is never published, so do not host or link it. |
| `listing.md` | Field counts and open items for the listing. | The count command is in the file. It does not repeat the copy. |
| `listing/app-name.txt` | Store name, 24 of 30 characters. | Create app and the store listing. |
| `listing/short-description.txt` | Short description, 72 of 80 characters. | Store listing. |
| `listing/full-description.txt` | Full description, 3351 of 4000 characters. | Store listing. |
| `listing/release-notes.txt` | Release notes for the first internal test, 397 of 500 characters. | First internal release. |
| `icon-512.png` | 512×512 store icon, rendered from `assets/recur.svg`. | `node scripts/generate-icons.mjs` (see below). |
| `feature-graphic.png` | 1024×500 feature graphic, no alpha. | Render command below. |
| `source/feature-graphic.html` | HTML source of the feature graphic. | Input to the render command below. |
| `screenshots/01-recurring.png`, `screenshots/02-pay.png`, `screenshots/03-accounts.png`, `screenshots/04-activity.png`, `screenshots/05-stats.png`, `screenshots/06-loans.png` | Six phone screenshots, 1080×2280, no alpha. | Upload in file-name order. How they were made is below. |
| `source/screenshot-seed.json` | Made-up backup that fills the app for the screenshots. | Settings → Import. |

## Regenerate

### App icon

```
node scripts/generate-icons.mjs
```

This writes `store/google-play/icon-512.png` and also rewrites the app's icon, splash, favicon and adaptive icon files in `assets/`. It needs `sharp`, which is in `devDependencies`. The output is deterministic: a re-run on the same SVG left every file byte-identical.

### Feature graphic

Run from the repo root, after `npm install` (the fonts load from local files):

```
npx -y playwright@1.64.1 screenshot --viewport-size="1024, 500" --wait-for-selector=html.ready \
  file://$PWD/store/google-play/source/feature-graphic.html "$TMPDIR/fg-raw.png"
```

Then flatten the raw render onto `#161618`, remove the alpha channel and write the PNG with sharp:

```
node -e "require('sharp')('$TMPDIR/fg-raw.png').flatten({ background: '#161618' }).removeAlpha().png().toFile('store/google-play/feature-graphic.png')"
```

Playwright is not in `package.json`. The `npx -y playwright@1.64.1` command downloads it on first run. Chromium is a separate download, so run `npx -y playwright@1.64.1 install chromium` once before the first render. Version 1.64.1 is the pinned version. It exists on npm (`npm view playwright@1.64.1 version` prints `1.64.1`).

### Screenshots

There is no single command. The emulator is not kept in the repo, so the steps are the record:

1. Start a clean Android emulator and install a release APK.
2. Pin its clock to Fri 2027-01-15 09:41, Asia/Manila.
3. Import `source/screenshot-seed.json` through Settings → Import (backup restore).
4. Capture each screen with `adb exec-out screencap -p`.
5. Crop the top 120 px (the status bar) from each capture with sharp.

The seeded data is made up and uses generic account and bill names only.

## Pending

- **Privacy policy hosting.** One-time setup for the owner: enable GitHub Pages with the "GitHub Actions" source, add the secret `PRIVACY_CONTACT_EMAIL` and the variable `PRIVACY_EFFECTIVE_DATE`, then run the "Privacy policy pages" workflow (`console-answers.md` §12 step 10). Paste https://karmablackshaw.github.io/recur/privacy-policy/ under App content → Privacy policy. `privacy-policy-evidence.md` stays unpublished. Not done yet.
- **In-app privacy policy link.** Built: Settings → About → Privacy policy opens the hosted URL. It needs the next build. It is required before the closed test, not before the internal upload (decision D24).
- **Owner choices** in `console-answers.md`: account type and financial features (§2), Data safety and `allowBackup` (§4), target audience (§6), category (§11).
- **Closed test.** A new personal account needs at least 12 testers opted in for 14 days in a row before production (`console-answers.md` §1 and §12 step 12).
- **First upload.** Follow `console-answers.md` §12, steps 1 to 13, in order.
