# Google Play listing

Store listing copy for Recur. The copy lives in the four files below, one per Play Console field. This file holds the counts and the open items, and does not repeat the copy.

## Fields

| Field | File | Count | Limit |
|---|---|---|---|
| App name | `listing/app-name.txt` | 24 | 30 |
| Short description | `listing/short-description.txt` | 72 | 80 |
| Full description | `listing/full-description.txt` | 3351 | 4000 |
| Release notes (first internal test) | `listing/release-notes.txt` | 397 | 500 |

Counts are code points, trailing newline excluded. The files are plain UTF-8 with no trailing newline and no markdown. Output of the count command:

```
app-name.txt 24 / 30 OK
short-description.txt 72 / 80 OK
full-description.txt 3351 / 4000 OK
release-notes.txt 397 / 500 OK
```

Command, run from the repo root:

```
node -e 'const fs=require("fs");const d="store/google-play/listing/";for(const [f,m] of [["app-name.txt",30],["short-description.txt",80],["full-description.txt",4000],["release-notes.txt",500]]){const s=fs.readFileSync(d+f,"utf8").replace(/\n$/,"");const n=[...s].length;console.log(f,n,"/",m,n<=m?"OK":"OVER")}'
```

## Notes

- The store name is `Recur - Bills & Expenses` (ASCII hyphen). `app-name.txt` is the one source of truth. `expo.name` stays `Recur`.
- The copy describes only features that ship on `staging` today. Nothing from the open PRs numbered 188 to 195.
- The short description and the opening of the full description carry the feature graphic's promise (see what is due, mark it paid in a tap or two) and say plainly that Recur records payments and moves no money (D28, h19 F7). The graphic's headline is "See what's due, mark it paid." (owner, PR #199; supersedes D23).
- Generic account and bill names only. No bank, e-wallet, utility or streaming brand.
- Loans is described as a personal IOU tracker. The copy says Recur does not lend money, send money or process payments.
- The privacy line says Recur does not send data anywhere and names the two ways a copy can leave the phone: an exported backup and Android's own device backup.
- Category: see `console-answers.md` § 11. Store settings.
- Contact email: `[CONTACT_EMAIL]` (placeholder, the owner fills it in Play Console).

## Open items

- Feature graphic and screenshots live in their own files under `store/google-play/`.
- Privacy policy URL is pending hosting.
