# Design System: Recur

**Skill:** stitch-design-taste, adapted to a native React Native app (Expo Router, NativeWind v4, dark only).
Sizes are in dp. NativeWind's rem is 14 on native (`text-sm` is 12.25px, `w-9` is 31.5dp), so shared
primitives use explicit px values. Code conventions live in `CLAUDE.md`; this file owns the visual language.

## Configuration

| Dial | Level | Why |
|------|-------|-----|
| **Creativity** | `4` | A personal ledger. Personality comes from Oswald numerals and one indigo accent, not layout experiments. |
| **Density** | `6` | Lists are the product. Rows are 56dp so a phone screen shows a dozen of them. |
| **Variance** | `2` | One predictable column. People scan amounts here; they do not explore layouts. |
| **Motion Intent** | `3` | Motion only for feedback and state change: list entry, swipe, sheets. No idle loops. |

## 1. Visual Theme & Atmosphere
A dark, quiet ledger. Near-black canvas, white numerals, and color that appears only when it means
something: mint when money arrives or a bill is paid, coral when something is late, indigo for cards,
loans and the one primary action. Lists run full-bleed and borderless so the eye travels down the amounts,
not around boxes. Elevated surfaces (KPI tiles, balance heroes, sheets) are rare, which is exactly why
they read as important.

## 2. Color Palette & Roles
- **Ledger Black** (#161618): canvas behind every screen and every list row.
- **Raised Graphite** (#1C1C1E): elevated containers only (KPI tiles, hero balances, inputs, sheets).
- **Hairline** (rgba(255,255,255,0.07)): 1px border on elevated containers.
- **Ink** (#FFFFFF): titles, amounts, headings.
- **Secondary Graphite** (rgba(255,255,255,0.65)): meta lines, captions, secondary copy.
- **Muted Graphite** (rgba(255,255,255,0.50)): tertiary text, ended or de-emphasized rows.
- **Indigo** (#6366F1) with **Periwinkle** (#818CF8): the single accent family. Primary buttons, active tab,
  links, and the "card, loan, charged" signal.
- **Mint** (#34D399): signal only. Money in; "paid" at the summary level (KPI tile, band header, Pay action).
- **Coral** (#F87171): signal only. Late, overdrawn, destructive.

Rules:
- One accent family. Indigo is the existing brand and stays, always flat: no glows, no gradients, no neon.
- Mint and coral are states, never decoration.
- Tints are a signal color at 15% for icon tiles and 6 to 10% for tinted panels.
- Categories never get their own colors. A neutral tile plus a glyph identifies them.
- Never pure black (#000000).

## 3. Typography Rules
- **Display: Oswald Medium.** Tab titles 28px, detail titles and day numbers 22px, hero balances 32px.
  Condensed, so large numbers stay narrow.
- **Amounts: Oswald Regular.** 16px in list rows, 17px in cards. Band totals use Oswald Medium 13px.
- **Body: Quicksand** 400, 500, 700. Row titles 14px bold, body 14px, button labels 12.25px bold.
- **Meta: Quicksand Medium 10.5px.** Meta lines and captions.
- **Overline: Quicksand Bold 10.5px**, uppercase, wide tracking. Band headers and section labels only.
- **Banned:** Inter, any serif, the system default font, monospace.

## 4. Component Stylings

### List Row (`components/ui/AppListRow.tsx`)
The one row for every money item: expenses, card bills, income, interest, transfers, bill payments, loans,
account transactions. Never hand-build another row.

```
[tile]  Title                                  Amount
        Meta                                  Caption
```

- **Frame:** full-bleed, 56dp minimum height, 17.5dp side gutters, 10.5dp gaps, Ledger Black fill (opaque,
  so swipe actions stay hidden until revealed). No border, no card, no divider.
- **Tile:** 36dp square, 10.5dp radius, 17px Feather glyph. The glyph says what the money was for
  (`categoryIcon()` for categories; transfer, interest, card or person for the other kinds). The tint says
  direction or state.
- **Title:** Quicksand Bold 14px Ink, one line, truncates first.
- **Meta:** what or where, Quicksand 10.5px Secondary Graphite, one line, at most one " · " ("Housing · BPI").
- **Amount:** Oswald 16px. Never truncated.
- **Caption:** when, or which state, 10.5px under the amount. Upcoming dates read "Today", "Tomorrow",
  "in 4 days", then "Nov 30". Late reads "3 days late" in coral. Settled reads "Paid Oct 21" in the neutral
  tone (the band or KPI already says paid, so a mint caption on every row would only repeat it) or
  "Charged Oct 21" in periwinkle. A part-paid bill's amount is what's left and its caption reads
  "₱1,000.00 paid · in 4 days" (or "· 3 days late", coral). Ledger rows under a day header carry no date; they only flag "Charged".
  A loan payment dated after a backdated payoff reads "₱20.00 more than owed" in the neutral tone.
- **Accessory:** optional trailing Muted Graphite glyph: chevron to drill in.
- **Pressed:** opacity 0.7. A row with `onPress` is a button; without it, one accessible element with the
  full spoken label.

| Tone | Tile | Amount | Caption | Used for |
|------|------|--------|---------|----------|
| neutral | white 6% | Ink | Secondary Graphite | default |
| positive | Mint 15% | Mint | Mint | money in (income, interest, repayments, collected loans) |
| negative | Coral 15% | Coral | Coral | late |
| accent | Periwinkle 15% | Periwinkle | Periwinkle | card bills and charges, loans, people |
| muted | white 4% | Secondary Graphite | Muted Graphite | ended or not-due rows, reverted originals, transfer amounts |

- **Swipe (`SwipeableRow`):** a full drag right pays or unpays (mint, 80dp; Undo in the snackbar). Both ask first: Pay
  with the confirm sheet (amount, account and month; a TBD bill opens the Pay sheet instead), Unpay with an Alert. Dragging
  left reveals Delete (`trash-2`) or, for a bill payment, a transfer or a loan repayment, Revert (`rotate-ccw`), both
  coral, 80dp; both confirm with an Alert, and Revert keeps the original in history (history rows: transfers and
  loan payments revert; income deletes). Only one row stays open at a time, and opening one gives a selection haptic. Home peeks the
  Pay swipe once on the first unpaid row to teach it.
- **Reverted and reversal rows:** a reverted original keeps its glyph and signed amount, is muted, captions
  "Reverted Nov 5" (the date of its reversal) and has no tap or swipe. Its reversal row (`rotate-ccw` tile, "Reversal: <original title>") is an
  ordinary row in its direction's tone, also with no tap or swipe.
- **Loan rows (`LoanRow`):** `user` tile, accent. Active: amount is what's left, meta "account · interest", caption the
  lent date, "Nov 20, 2026". Settled: amount is what
  was paid, in mint, meta "Settled", caption the settled date the same way. On the borrower page the title is the
  loan's note, else "Lent ₱X" (the date already sits in the caption).
- **Loan repayment rows:** one row per repayment, not one per loan it touched. Activity shows `arrow-down-left` mint,
  "<Name> repaid", meta "account · loan(s)" and caption "Settled" or "n settled", plus "+₱X extra" when it overpaid.
  The borrower page lists them on its Payments tab (`AppTabs` All, Active, Settled, Payments, each with its count; All is the default. A
  `swap-vertical` header icon on the loan tabs opens Sort loans: Newest lent (default), Oldest lent, Active first or
  Settled first, newest lent within each group; the choice is a preference, kept for every borrower), newest first: title "Paid into <account>", meta "n loans · k settled" (or "n loans · +₱X
  extra" when it overpaid, which settles every loan it paid), caption the date, as on loan rows. They have no tap; dragging left reveals Revert
  (`rotate-ccw`, coral), which asks with an Alert. A reverted repayment leaves both lists, and its rows stay in the
  account's history, marked reverted.
- **Loan page:** the hero meta reads "Lent ₱X"; detail rows "Lent on" and, once settled, "Settled on" read
  "Nov 20, 2026", and so do the History date headers. A Photos row sits above History: 72dp rounded-xl
  thumbnails scrolling sideways, then a dashed tile with a muted `image` glyph that adds more (a spinner while saving).
  Tapping a photo opens it full screen under the loan's header, whose coral `trash-2` removes it after an Alert.

### Detail Row (`components/ui/AppDetailRow.tsx`)
One label and value on a line: the facts on a detail screen or sheet (a bill's plan, a loan's totals, a transfer, a
card bill, a card's limit and dates). Never hand-build another.

- Meta label on the left, Quicksand Medium 14px Ink value on the right, 5.25dp above and below, 14dp between them.
- No side gutters: the screen or sheet around the rows sets them.
- A long value wraps under itself, right-aligned, and never pushes the label.
- The value takes a List Row tone when it signals something, e.g. Coral for a card over its limit.
- A row that opens something adds a 16dp Muted chevron after the value, and the whole row is the tap target.

### Band Header
Overline label in its signal color, optional count and caption, total on the right. Collapsible bands
(Home months) add a chevron and announce expanded or collapsed.

### Day Header
Day number in Oswald 22px, weekday (weekends periwinkle, weekdays muted; coral stays reserved for "late"), month and
year, optional day total. Lists that only go one way sum the day. Activity's All and Loans, and Home's Recent activity,
mix money in and out, so their days show a signed net instead: "+₱82.24" in mint when more came in, "−₱392.99" when
more went out. All's net follows the hero's rules, so the days add up to "Net this month"; Home's Recent activity uses
the same net over the whole day, even when the list stops partway through it. A day with nothing counted in it (only
card charges, plain transfers or loans) shows no total.

### Cards
Only where elevation communicates hierarchy: KPI tiles, hero balances (Activity, loans, net worth), Stats' Net so far
totals, account cards, Home's month card, and Home's setup checklist, card suggestion and backup nudge.
14dp radius (21dp for account cards), Raised Graphite or a 10% tint, 1px Hairline. Never wrap list rows
in cards.

### Hero Amount (`components/ui/AppHeroAmount.tsx`)
The big total on every hero card: Activity, net worth, Home's month card, Loans, a borrower, a loan and a bill. Never
hand-build another.

- Oswald Medium 32px on one line. A total too wide for the card shrinks to fit, down to 70%.
- Its color is a List Row amount tone: Ink by default, Coral when negative, Secondary Graphite for nothing yet or a
  bill that isn't due that month, and the card's own signal color on tinted heroes.

### Hero Card (`components/ui/AppHeroCard.tsx`)
The tinted card behind Activity's, the Loans tab's, a borrower's and a loan's hero, Stats' Net so far totals, and the
net worth history page's point card:
overline, Hero Amount, then the screen's own lines under it. Never hand-build another tint map.

- One tone sets both the 10% tint with its 20% border and the amount color: Indigo or Periwinkle with a Periwinkle
  total, Mint with a Mint total, or neutral (4% white, Hairline) with an Ink total.
- A negative total turns Coral and keeps the card's tint (Activity's net).
- A card with several figures and no one total (Stats' Income and Expenses) leaves out the Hero Amount: its own lines
  sit straight under the overline.
- 20dp padding. A footer row (`AppHeroFooterRow`: Activity's Stats row, and the net worth hero's "Net worth over time"
  row on Accounts) sits under the body, whose bottom padding drops to 12dp. Accounts' hero keeps its own box (Coral-tinted
  when negative) and `px-4`, and only shares the row.
- The screen sets only the card's margins.

### Activity filters (`components/activity/ActivityFilterPanel.tsx`, `CategoryFilterSheet.tsx`)
How Activity narrows by keyword, type and category without going through Stats. Every filter lives in one panel,
so the page itself stays header, Month/Year tabs, hero and list.

```
Activity              ‹ 2026 ›  [≡]②
┌──────────────────────────────────────┐
│ Keyword                              │
│ [ Name, note, account or amount    ] │
│ Type                                 │
│ (All)(Paid)(Charged)(Income)(Transf… │
│ Category                             │
│ ┌──────────────────────────────────┐ │
│ │ [▦] Utilities                 ⌄  │ │
│ │     14 transactions              │ │
│ └──────────────────────────────────┘ │
│ Clear all                   [ Done ] │
└──────────────────────────────────────┘
[ Month | Year ]
 Utilities spent this year ...
  (page pushed down, not dimmed)
```

- Toggle: a 20px Feather `sliders` glyph at the end of the header, 44dp. Secondary Graphite at rest, periwinkle while
  the panel is open or a filter is on. With the panel closed and filters on, a 16dp Indigo badge on its top-right
  corner counts them (keyword, type, category) in Quicksand Bold 10px Ink.
- Panel: a Raised Graphite card with a Hairline border and 21dp corners, 10.5dp from the screen edges, in the page
  flow just under the header, so the tabs, hero and list move down below it; no scrim. It fades in (150ms, none
  with reduced motion); Done or the toggle closes it. Filters apply as they change and stay on when it closes.
- Sections, each under a label: "Keyword" text field (name, note, account or amount); "Type" chips (All, Paid,
  Charged, Income, Transfers, Loans), scrolling edge to edge inside the card;
  "Category" row in the input frame: a 36dp neutral tile with the category's glyph (a grid for none), its name over
  the listed row count ("All categories" over "Income and expenses" when none), and a Muted chevron-down. It opens
  the category sheet.
- Footer: a periwinkle "Clear all" text action on the left, only while a filter is on, and a primary "Done" button
  on the right.
- The three combine. A keyword searches every month of the type's rows (the period navigator, tabs and hero hide)
  and reads "3 results for "phone" in Paid, Utilities". A category keeps the rows of its slice that the type
  lists; the hero names it: "Utilities spent this year".
- Sheet: "Category", content-sized. Income/Expenses underline tabs with their totals (as on Stats), opening on the
  filtered category's side, else Income from the Income type and Expenses from any other. Under them, the categories
  the listed rows add to (the period's, or the keyword's matches) as radio chips, biggest first (Stats' slices); the
  current one is selected. Nothing to pick reads "Nothing spent in October" / `No income matching "phone"` as meta.
- Picking one closes the sheet, then filters Activity to it. Opening a Stats category resets the type to All, since
  its slice counts every row.

### Month card (`components/HomeMonthStats.tsx`)
One Raised Graphite card at the top of Home, under the greeting, built like the other hero cards. Its lead is Spent
for the month: an overline naming the figure and the month ("Spent in October") over an Oswald Medium 32px total.
Received sits beside it (overline, Oswald 17px, Mint above zero). Below a Hairline, 44dp link rows (a 16dp Periwinkle
glyph, label, Oswald 17px amount, Muted chevron) show Charged (only with a credit card and only while the month has
charges) and Owed to you (only while someone owes you). Month figures stay above the rows, because Owed to you is a
standing balance, not a month total. Zero amounts go Secondary Graphite. When nothing was spent, received or charged
yet (the 1st of a month), the figures give way to the month name and "Nothing spent or received yet", and that block
is not tappable. Each figure opens Activity on the matching type for the month (Spent: Paid, Received: Income, Charged:
Charged); Owed to you opens Loans' Active chip. No tiles, progress bars or Hairline-split grids.

### Card suggestion (`components/CardSuggestion.tsx`)
One line on Home, under the month card (or the checklist) and above the backup nudge, naming the credit card that
gives a purchase made today the most days before its bill is due.

```
┌──────────────────────────────────────────────────┐
│ [▭] Use today: BPI Amore · due Nov 25 (32 days) › │
└──────────────────────────────────────────────────┘
```

- A Raised Graphite row with a Hairline border, 44dp tall, built like the backup nudge: a 16dp Periwinkle
  `credit-card` glyph, the line in meta 13px with the card name in body-bold, and a Muted chevron. A line too long
  for the row wraps after the "·", keeping "due Dec 25 (32 days)" whole on the second line.
- "due today" replaces the date and count when the bill falls due today (a short month's clamp).
- Tapping it opens the card's account page. It hides when fewer than two active cards have both a statement and a
  due day, or when every card with a limit is maxed out.

### Buttons (`AppButton`)
Primary: Indigo fill, Ink label. Tonal: Indigo 15% with a Periwinkle label. Ghost: Hairline outline.
Destructive: coral. 52dp tall, 10.5dp radius. One primary action per screen.

### Inputs (`AppTextInput`)
Label above (Quicksand Bold 11px, Muted Graphite at full strength so it clears 4.5:1), coral error text below,
Raised Graphite field with a Hairline border, 52dp tall. Every field is a react-hook-form `Controller`; Save stays
disabled until the form is valid, and the hint under it names what's missing ("Enter an amount to save"). Errors
appear once a field has been touched, never while the first characters are typed.

Fields that open a picker use `AppSelectField` (same frame, value + chevron). Dates use `AppDateField` (Android's
native dialog, an `AppCalendar` sheet on iOS), months `AppMonthField` (month + year wheel), days of the month
`AppDayField` (a 1–31 grid: "Every month on the 15th"). Never type a date or day number.

### Check row (`AppCheckRow`)
The form's yes/no option, and its only one: no switches. A Raised Graphite row with a Hairline border, 12dp radius,
at least 52dp tall like the fields around it, 14dp side padding, 12dp above it and 4dp below. A 20dp box (2dp Muted
Graphite border; ticked, Indigo fill with an Ink check) sits 12dp left of the copy, and the whole row toggles it.
Label in Quicksand Medium 14px Ink, an optional one-line description under it in meta.

Copy: the label names the option in sentence case, no question mark ("Variable amount", "Set an end month", "Existing
loan"); the description says what ticking it does, with no closing period ("Stops recurring after this month", "No
account is debited"). Fields the option adds or removes sit right under the row and appear or disappear with it, never
greyed out in place; a note about the change it makes (the loan form's "₱300.00 goes back to GCash") goes directly
below it in meta.

### Form header (`AppFormHeader`)
Back chevron, centered title in sentence case ("Add expense", "Edit transfer"), and on long forms a periwinkle
"Save" on the right so it stays reachable above the keyboard. Leaving a dirty form asks "Discard changes?".

### Snackbar (`useSnackbar`)
Feedback for reversible actions: one line plus an optional action ("Gym marked paid · Undo"), Raised Graphite with
a Hairline border, above the tab bar, gone after 5s. Never for errors (those are Alerts).

### Pay sheet
Opened when a bill's amount isn't known, from a bill's Mark paid, or by tapping an unpaid bill in Home's due lists or
in the Recurring tab's Overdue and Unpaid bands (for that month's bill). Its meta line reads the cycle and due date
("October bill · due Oct 1", plus " · 31 days late" when overdue), then three inputs: Amount (prefilled, blank when
TBD; ₱0 is allowed for a month with no bill), Paid on (an `AppDateField`, today by default, no future dates) and Pay
from (an `AppSelectField` that opens the account picker; the bill's account, or Cash when it has none or it's archived;
editing a payment keeps that payment's account). On an unpaid bill, Paid so far and Left rows sit under the meta line
(Left is hidden for a TBD bill), and there are two buttons: Mark as paid and Pay part, rest later (tonal). Paid on can't
be earlier than the month's latest part payment, and once the edited amount covers what's left the hint reads "That
covers the bill — use Mark as paid". Editing one payment (from the bill page's Payments list or a paid bill) shows a
single Save payment. Mark as paid closes the sheet and pays once it's gone. Opened from a
bill row, it adds Details (tonal) under Mark as paid, which opens the bill's page for that month. Every other row skips
the sheet: it opens the bill page, or a one-off's editor, directly.
The bill page lists a month's payments under a "Payments" header, between the hero and the details, while that month
is unpaid with a part payment or paid with two or more: one List Row per payment (date, account, amount), tap to edit it,
swipe left to revert it. A month paid in several parts shows only Mark unpaid in the hero.

### Card bill sheet
Cut-off and Estimate rows, the Statement amount input (Save amount, Use estimate), then Paid and Remaining. While the
bill is unpaid it pays in place with the Pay sheet's inputs: Payment (prefilled with what's left; it follows the
statement amount until typed over), Paid on (after the cut-off, since an earlier payment counts in the statement), Pay
from (non-credit accounts only), Payment fee and Note (both optional). A TBD bill owes ₱0, so it shows them once a
statement amount is saved. Pay bill closes the sheet and records the card payment once it's gone. It's the one card
payment form: the card's page opens it from both its "Payment due" row and its Pay bill button; with nothing owed,
Pay bill opens the Transfer screen to the card instead, to pay it ahead.

### Confirm sheet (`AppConfirmSheet`)
Content-sized sheet. The title is the question ("Mark Netflix paid?"), then a meta line (the cycle and its due date or
days late), a neutral Hero Card with the amount (overline Amount, or Left to pay with "₱X paid so far" under it) and a
hairline footer naming the Pay from account with its logo. A primary confirm and a ghost Cancel stack full width below.
Closing it any way writes nothing; confirming closes it and writes once it's gone. Deleting a category in use
(`MoveCategorySheet`) asks the same way: "Delete Food?", a meta line counting the rows that use it, and a "Move to"
radio list of the other categories of its kind; its "Move and delete" stays disabled until one is picked. Unpay and
revert still confirm with an Alert.

### Sheets
`@gorhom/bottom-sheet` modals, content-sized. No plain `Modal` for primary flows. Every `BottomSheetModal` passes
`accessible={false}`: gorhom's default makes the whole sheet one element and hides its controls from screen readers.
A picker opened from a sheet (Pay from, Paid on) stacks over it, and the sheet is still there when the picker closes.
Every sheet is an `AppBottomSheet`, which draws the title, Close and backdrop and closes on Android Back; content lines
up with the title at `px-4`. An action whose write changes what the open sheet shows (Save balance, Revert transfer)
closes the sheet first and writes once it's gone. A save that keeps the sheet open, like a card bill's statement amount,
updates it in place. A sheet whose content can outgrow the space above the keyboard passes `scrollable`.

Detail sheets (tap a Transfer, Card bill or Loan row to read it and act on it) share one layout:
label/value rows under the title, then full-width actions stacked under them, one primary at most and the destructive
one last. A card bill opened from Home adds Details (tonal), which opens the card's account page.

### Stats (`app/stats.tsx`)
A pushed page, not a tab. The Activity hero ends with a hairline-separated 44dp "Stats" row (Secondary Graphite
pie-chart glyph, Ink label, Muted chevron; neutral because it sits on mint and periwinkle heroes alike) that opens it
on Activity's month or year and Income/Expenses. Header: back chevron, 22px `title`, a 20dp Periwinkle view glyph
(trending-up on the donut, pie-chart on the line) that switches the two views, `PeriodNavigator`; no tab bar or FAB. Each category row ends with a Muted chevron and opens Activity filtered to it.
Underline tabs (`AppUnderlineTabs`) switch Income and Expenses and show each total, with a Periwinkle underline on the
active one, since mint and coral stay states. The donut (`AppDonutChart`) and each row's 3dp share bar use `chartHues` by rank within the period, biggest first, so
a hue says which slice is which row and never belongs to a category. Past the sixth, categories fold into one neutral
"Others" slice. Slices of 2% or more have a label in a column beside the ring, tied to it by a thin curved line in its
hue; labels stack so they never touch, and long names truncate. Smaller slices rely on the list, because their lines
would bundle at the top of the ring. Row tiles stay neutral with a glyph. Amounts and labels stay in Ink
and Secondary Graphite.

A centred "Savings rate 34%" line (`components/stats/SavingsRateLine.tsx`) sits between the underline tabs and the
list, the same on Income and Expenses and for Month and Year. "Savings rate" is in `meta`; the value is Mint above
zero, Periwinkle below (U+2212 minus: "−12%") and Ink at "0%". It is left out when the period has no income.

Net so far view (`components/stats/StatsTrendView.tsx`, `AppLineChart`): the underline tabs give way to a Periwinkle
Hero Card (the Loans tab's "Owed to you" look) holding an overline readout, "By Oct 12 · ahead ₱X" ("behind" below
zero, "even" at it), and a legend of three figures: Income and Expenses, each with an 8dp dot (Mint, Periwinkle), both
running totals to the readout's day, then "Savings rate" with no dot. It follows the readout like the others, uses
the donut view's value tones (below), and is left out while the running income is zero. The chart sits under the card, outside it. The line is the running net,
income so far minus expenses so far, per day for a month and per month for a year. It starts at the period's first
day and stops at today, so a current period leaves the rest of the plot empty. The line is Ink at 2dp; the area
between it and zero is Mint (18%) above and Periwinkle below, split exactly where the line crosses. Zero is a Muted
line, the other gridlines Hairline. The line ends in a 3dp Ink dot and the signed net (`+₱240.00`, `−₱100.00`) in
12px Bold, Mint ahead and Periwinkle behind, beside the dot when it fits, else above or below it. Sparse Secondary
Graphite ticks sit under the plot (1, 8, 15, 22, 29; month initials). Tapping or dragging across the plot drops a
Muted crosshair and a 4.5dp dot (Mint ahead, Periwinkle behind, ringed in the page background) on that day, and the
readout and legend follow it; tapping it again goes back to today. Under the chart, each day or month so far with
activity is an `AppListRow`, newest first: spent as the amount, received as a Mint `+` caption. Tapping one selects
its point and scrolls back to the chart.

### Net worth history (`app/net-worth.tsx`)
A pushed page, not a tab. The Accounts net worth hero ends with a hairline-separated 44dp "Net worth over time" row
(Secondary Graphite `trending-up` glyph, Ink label, Muted chevron; the row stays when amounts are hidden) that opens
it. It opens in the same hidden or shown state Accounts has, and its own eye toggle (the Accounts one) changes only the
page. Header: back chevron, 22px `title` "Net worth", eye toggle; no tab bar or FAB. Range tabs (`AppTabs`): "6 months"
(default), "12 months", "All".

A neutral Hero Card (`components/netWorth/NetWorthPointHero.tsx`) shows one point: overline "Net worth today" or
"Net worth · end of Aug 2026", the signed Hero Amount (Coral when negative), a change line "+₱42,376.12 since Jul 31"
(Mint above zero, Periwinkle below, Secondary Graphite at zero; the year only when the window starts in an earlier
year; no line on the window's first month or while amounts are hidden), then the Assets / Lent (only while someone owes
you) / Owed row under a hairline.

The chart (`AppLineChart`) is scaled from the window's first month, not ₱0: Ink line at 2dp, area Mint above that first
value and Periwinkle below, the end label the signed change over the window. Tick labels are month initials; on "All"
a January shows its year and Apr/Jul/Oct their initial, and very long histories keep only some Januaries
(`utils/netWorth/netWorthTicks.ts`). Tapping or dragging drops the Muted crosshair and a dot (Mint above the first
value, Periwinkle below) and the card follows; tapping it again goes back to today.

Under the chart, one `AppListRow` per month, newest first (`calendar` glyph, "August 2026", a "Today" meta on the
latest, the net worth as the amount in Coral when negative, the change from the month before as the caption in Mint or
Periwinkle, "First month" in Muted on the first recorded month). Tapping a row selects its point and scrolls back to
the chart.

One point so far (history began this month): the hero and the `trending-up` empty state "One month so far" with
"Recur has records from <month year> only. The line starts when <month> ends.", no tabs.

Hidden: every figure reads "₱••••••", and the change line, row captions and end label are dropped; the line, ticks and
crosshair stay. It hides again when the app leaves the foreground.

### Home-screen widget (Android)
"Quick add", a 4x1 row of Expense, Income, Transfer and Loan that opens each add form (`modules/quick-add-widget`).
Raised Graphite with a Hairline border and the system widget radius (21dp before Android 12). Each button is a List
Row tile (36dp, 10.5dp radius, Indigo 15%, 17dp Periwinkle Feather glyph) over a 12sp Ink label, and announces its
FAB label ("New expense").

"Upcoming bills" (`modules/upcoming-bills-widget`), 4x2 by default and at least 250dp wide, lists Home's Overdue and
Upcoming recurring dues and card bills, overdue first, each by due date. Same surface as Quick add. A 44dp header (11sp
Secondary "UPCOMING BILLS", a coral "N late" when something is late, and a chevron) opens Home, over a Hairline. When
something is late the rows sit under 10sp all-caps bands, coral "Overdue" and Secondary "Upcoming"; otherwise there
are no bands. Each 52dp row is a List Row: a 36dp tile (coral when late, indigo for a card bill, neutral otherwise), a
14sp medium Ink title over an 11sp meta, and a 15sp amount over an 11sp caption ("in 4 days", coral "3 days late",
"₱1,000.00 paid · in 4 days" when part-paid). A row opens its bill's page (a card bill, the card's page). The empty
state ("All caught up", or "No bills loaded yet" before the rows first load) opens Home too. At midnight, without the
app, captions and the late count roll over and the rows are rebuilt from the database.

### Empty and Loading States
Empty: one large muted glyph, a short title, one plain sentence, and the action that fills it when there
is one. Loading: `LoadingState` for whole screens only; lists never flash a spinner per row.

## 5. Layout Principles
- One column. 17.5dp side gutters on headers, cards and row content.
- Group with headers and whitespace (band headers, day headers), not boxes.
- Scroll views keep 140dp of bottom padding so the floating tab bar never covers the last row.
- Touch targets are at least 44dp.
- Money lists sort by date. Home opens on the month card, then Overdue, this month, and all of next month (so its
  bills can be paid ahead), then Recent activity, which ends with "All activity". New users get a three-step "Get started"
  checklist, shown in place of the month card until they have three expenses. With two or more credit cards, a "Use
  today" line under it names the card to charge; a backup nudge appears when the last backup is over 30 days old.
- Home Overdue also lists unpaid dues and card bills from the last 3 months; their caption keeps counting "N days late".
- The Accounts tab keeps archived accounts in a collapsed "Archived" band under the grid: compact cards at 60%
  opacity, captioned "Archived". The net worth hero breaks down into Assets, Lent (only while someone owes you)
  and Owed under a hairline, and ends in a "Net worth over time" row that opens the history page. The header's layers toggle (saved, carried in backups) groups active accounts into a
  band per bank, in account order, with accounts that have no bank last under "Other". Before it, an eye toggle
  shows the tab's amounts: the hero and every card read "₱••••••" (and "••% used") until it's tapped, and hide
  again whenever another tab is picked or the app leaves the foreground. Opening an account and coming back keeps
  them shown. The history page opens in the state the tab has.
- Activity's hero shows only its overline and the period's total, above the Stats row: no breakdown under the
  total for any type. Stats carries the detail. The one exception is Paid: its total counts every fee in the period
  (transfer fees included, which the list doesn't show), so while there are any it reads "Incl. ₱X fees" under it.
- Activity has Month/Year tabs (`AppTabs`, as on Stats) under its header, and a filter toggle at the header's end
  that opens the filters panel under it (Keyword, Type, Category); a badge on it counts the filters on. Filtered to
  a category (picked in the panel, or opened from a Stats category), the hero reads "<category> spent" or "received
  this month/year", and each day shows a signed total of what its rows added to the category.
- The Recurring tab ends with a muted "Not due" band for plans with no cycle that month (not started yet,
  ended, or a yearly plan outside its month): counted, never totalled, captioned "Starts Nov 2026",
  "Ended Aug 2026" or "Every Mar 10".

## 6. Motion & Interaction
- `react-native-reanimated` only; never the core `Animated` API.
- Expense rows enter with FadeInDown, 300ms, staggered 40ms and capped at 8 rows. Reduced motion turns
  it off.
- Swipe actions track the finger with no overshoot.
- A just-paid row lingers for 1.2s showing "Paid" before it leaves its list.
- No perpetual loops, shimmer or pulsing. Every animation answers "what just changed?".

## 7. Anti-Patterns (Banned)
- Emojis anywhere, including as icons.
- `StyleSheet.create`.
- Cards around list rows, or status pills inside them.
- Dates squeezed into icon tiles.
- The same status signal on every row: a green check, a "Paid" pill or a mint caption repeated down a list
  says nothing the header has not already said.
- Rainbow category colors, or any color without a meaning.
- More than one " · " in a meta or caption line; decorative dots.
- Neon glows, gradient text, pure black.
- Em-dashes in UI copy.
- Inter, serif or system fonts. One exception: the Android widget's labels use `sans-serif-medium`, because
  RemoteViews can't load app fonts.
