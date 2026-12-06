# Brand and design rules

The look is called **Dispatch**: a war-office desk. Paper, ink rules, one oxblood accent, serif type, square corners. This file is the rule book for anything a player sees or reads. Where the code does not follow a rule yet, section 10 says so.

Sources of truth: tokens in `src/app/globals.css`, shared components in `src/ui/kit.tsx` and `src/ui/layout.tsx`, power colors in `src/map/colors.ts`, order wording in `src/ui/text.ts`.

The wording rules (section 8) cover every string a player can read, wherever it is built. Besides `src/ui` and `src/app`, that means the engine's explanations, summaries and checklists (`src/engine/adjudicate/explain.ts`, `src/engine/summary.ts`, `src/engine/checklist.ts`, `src/engine/custom.ts`) and the server's error messages (`src/server/games.ts`, `src/server/http.ts`).

## 1. Principles

1. **The table comes first.** People are playing a board game together. A screen says what to do next in one glance, then gets out of the way.
2. **Phone first, thumb first.** Design at 375px wide. Laptops get a second column at `lg` (1024px). The Sheet alone uses `sm:`, to turn from a bottom sheet into a centered dialog. There are no other breakpoints. The table view (`/g/[code]/tv`) is the only screen designed for a TV.
3. **Paper, not plastic.** No shadows for depth, no gradients, no rounded pills, no icons where a word will do. Hierarchy comes from type, rules and space.
4. **One accent.** Oxblood marks the thing to do or the thing selected. Everything else is ink on paper.
5. **Plain words.** Say it the way one player would say it to another across the table.
6. **Reuse before you write.** If the kit has it, use it. If two screens need the same new thing, add it to the kit first.

## 2. Color

Use the Tailwind token classes only (`bg-surface`, `text-text-2`, `border-line`). Never write a hex value, `bg-white`, `text-black` or a Tailwind palette color (`red-600`) in a component. Day and night values swap under the same names, so a token that looks right by day is right at night.

| Token | Day | Night | Use for |
|---|---|---|---|
| `bg` | `#f3eee2` | `#16130f` | The page. Sticky bars. |
| `surface` | `#fbf8f0` | `#201c16` | Cards, sheets, buttons, fields. |
| `surface-2` | `#ebe4d3` | `#2a251d` | Hover, neutral pills, an off switch. |
| `text` | `#1f1a14` | `#efe6d2` | Body text, titles, ink rules. |
| `text-2` | `#5a4f40` | `#c2b59c` | Supporting text: descriptions, sub-lines, field labels. |
| `text-3` | `#6e6250` | `#9a8d76` | Hints, footnotes, "not yet" states. Never the only place a fact appears. |
| `line` | `#d8cfbc` | `#3a3328` | Card edges, row dividers, field borders. |
| `line-strong` | `#b9ad94` | `#5a4f40` | The rule under the sticky header, an off switch, quiet control borders. |
| `accent` | `#7d2620` | `#d98b7e` | Links, the primary button, the selected state, "your move". |
| `accent-text` | `#fbf8f0` | `#1a0f0c` | Text on `accent` or `danger` fills. |
| `accent-soft` | `#efdcd5` | `#3a211b` | Fill behind a selected choice. |
| `danger` / `danger-soft` | `#a8321f` / `#f5ddd5` | `#ef9b88` / `#3c1d17` | Errors, irreversible actions, under 1 minute on the timer. |
| `warning` / `warning-soft` | `#855700` / `#f4e6c6` | `#e7c06a` / `#3a2f14` | Heads-up that needs no action yet: a replaced link, under 5 minutes. |
| `success` / `success-soft` | `#2f5d3a` / `#dde8d9` | `#9cc79f` / `#1d3020` | Done: submitted, joined, an order set. |

Rules:

- **State colors always come with words or a mark** ("Submitted", "Not yet", ✓). Color is never the only signal.
- **Selected** is always the trio `border-accent bg-accent-soft text-accent` plus `font-semibold`, and `aria-pressed` on the button.
- **Contrast, measured.** `text`, `text-2`, `text-3`, `accent`, `danger`, `warning` and `success` all pass 4.5:1 on `bg`, `surface`, `surface-2` and their own `-soft` fill in both themes (lowest: `text-3` on `surface-2`, 4.7:1). `line` (1.4:1) and `line-strong` (2.1:1) do not pass 3:1: they decorate, they never carry meaning.
- **Allowed raw colors:** the QR code (black on white so scanners read it), power pieces (section 7), and `themeColor` in `src/app/layout.tsx`, which must match `bg`.
- **Themes.** Phones follow the system setting. The table view starts in night and has a Day / Night button; it sets `data-theme` on `<html>`. Check every change in both.

## 3. Type

| Face | Class | Use for |
|---|---|---|
| Newsreader (serif) | default | Everything you read: body, buttons, labels. |
| Fraunces (display serif) | `font-display` | Titles and headline numbers: page and card titles, the timer, supply-center counts. |
| Courier Prime | `font-mono` | Order notation (`A Par - Bur`) and raw links. Nothing else. |

One scale. Use the named class; write `text-[Npx]` only for the three steps that have no name.

| Step | Size | Class | Use for |
|---|---|---|---|
| Eyebrow | 11px | `text-[11px] uppercase tracking-[0.16em] text-text-3` | The context line above a title ("ENGLAND · FRIDAY NIGHT · K7QD"). |
| Caption | 13px | `text-xs` | Hints under a control, pills, footnotes. Usually `text-text-3`. |
| Small | 15px | `text-sm` | Supporting text, sub-lines, compact in-row buttons. Usually `text-text-2`. |
| Body | 17px | `text-base` (the default) | Body, buttons, choices, list rows. |
| Card title | 19px | `font-display text-lg font-semibold` | The `h2` of a card. |
| Phase title | 24px | `font-display text-2xl font-semibold leading-tight` | The sticky phase header only ("Spring 1901 · Orders"). At 26px it truncates beside a running timer on a 375px phone. |
| Title | 26px | `font-display text-[26px] font-semibold leading-tight` | Sheet titles, screen titles inside a tab, the timer. |
| Page title | 30px | `font-display text-3xl font-semibold leading-tight` | The one `h1` of a page. |
| Hero | 34px | `font-display text-[34px] font-semibold leading-tight` | The home page title only. |

- **Rubric** (`.rubric`: 13px, semibold, small caps spacing, `text-2`) heads a ruled list: "Your units", "Dispatches". An eyebrow sits above a title; a rubric sits above a list. Do not mix them.
- **Weights:** 400 body, 500 (`font-medium`) for names and form-group labels, 600 (`font-semibold`) for titles, selected items and primary buttons, 700 only in mono notation.
- **Italic** is for status and asides: pills, "Draft saved", "until orders close", hints on a choice row. Not for emphasis in body text.
- **Numbers that change** (timer, counts) get `tabular-nums`.
- **Fields are 16px.** `globals.css` forces it on `input`, `select` and `textarea` so iOS does not zoom. Do not put a text-size class on a field.
- **The table view scales with the screen** using `clamp()` and `vw` sizes. That is allowed in `src/ui/TableView.tsx` and nowhere else.

## 4. Shape, rules and space

- **Corners:** `rounded-sm` (2px) on every box, button and field. `rounded-full` on dots and the switch. No other radius class.
- **Borders are 1px.** `border-line` for card edges, dividers (`divide-line`) and fields. `border-line-strong` under the sticky header. `border-text` is an **ink rule**: map plates, the top of a sheet, the top of a sticky action bar. Secondary buttons use `border-text/70`.
- **No shadows**, with three exceptions, all for things that sit on top of other content: the Sheet's lifted edge and the switch knob (both owned by the kit), and the table view's banner over the map. The table view also draws the double rule under its headers with a hard-offset `shadow-[0_5px_0_-3px_var(--text)]`: that is an ink rule, not a shadow.
- **Card padding:** `p-4`. Use `p-5` for a card that stands alone as a message (loading, error, result, home page) and `p-3` for dense cards repeated once per power.
- **Gaps:** 12px (`space-y-3`) between cards on game screens, 16px (`space-y-4`) on setup and form pages, 8px (`gap-2`) between sibling buttons, 12px (`gap-3`) between the two ends of a row.
- **Page shell:** `<main className="safe-top safe-bottom mx-auto w-full max-w-md flex-1 px-4 py-8 lg:max-w-5xl lg:px-6 lg:py-12">`. Map screens use `px-3` and `lg:max-w-6xl`. `safe-top` and `safe-bottom` are required on every page: the app runs from the home screen.
- **Two columns on a laptop** come from `MapLayout`, `FormWithSummary` or `Columns` in `src/ui/layout.tsx`. Do not hand-write grid layouts on a page.

## 5. Components

Do not restyle a `<button>`, `<a>` or `<input>` by hand when one of these fits. Where they live today:

| File | Exports |
|---|---|
| `src/ui/kit.tsx` | `Button`, `HomeLink`, `Card`, `Plate`, `Pill`, `Switch`, `ErrorText`, `Sheet`, `ChoiceList`, `Choice`, `tabClass`, `SealIcon` |
| `src/ui/NewGameParts.tsx` | `Segmented`, `CountPicker`, `inputCls`, `FieldError`, `focusFirstInvalid`, `CreateButton` |
| `src/ui/ShareLink.tsx` | `ShareLink`, `QrCode` |
| `src/ui/layout.tsx` | `MapLayout`, `FormWithSummary`, `Columns`, `Unset` |
| `src/map/Board.tsx` | `Board`, `PieceIcon`, `CenterCounts` |

**Button**: 44px high, 17px text.

| Variant | Use for | Example |
|---|---|---|
| `primary` | The one main action on a screen or sheet. Never two. | "Create game", "Start game", "Review orders" |
| `secondary` (default) | Every other action. | "Open table view", "Make a link" |
| `accent` | A suggested choice among equals. Also say so in words. | The timer preset marked "suggested" |
| `ghost` | Low-emphasis: cancel, edit, change. With `text-danger`, the way in to a destructive action. | "Cancel", "Change", "Record a draw" |
| `danger` | The confirm button for something that cannot be undone. Only inside a Sheet. | "End the game as a draw", "Lock in orders" |

- Compact, for a button inside a list row: `className="px-2 text-sm"`. Never lower the height.
- The submit button in the sticky order bar may be `min-h-[50px]`.
- A busy button is `disabled` and its label changes to the "-ing…" form ("Creating…").
- **A link that looks like a button** puts the button classes on the link itself. Never nest `<Button>` inside `<Link>` or `<a>`.

**Text link**: `text-accent underline underline-offset-[3px]`, and `inline-flex min-h-11 items-center` when it stands alone. A link that goes forward ends in " ›" ("Open the game ›"). **HomeLink** ("‹ Home") goes at the top of every page reached from the home page, and at the bottom of the game page.

**Card**: `surface` with a `line` edge. `tone="success"` when the thing it holds is done (an order set, a build chosen). A card title is an `h2` in the card-title style; a form group inside a setup card is labelled with `text-sm font-medium`.

**Plate**: the double-ruled frame around a map on phones and laptops. Every in-game map sits in one.

**Pill**: a short status word in italics: "Joined" (`success`), "Link made" (`neutral`), "Game master" (`accent`). Not clickable. The tone names the meaning.

**Switch**: one on/off setting that applies at once. The label is the card's `h2`, linked with `labelledBy`; a sentence under it says what the current state does. For a choice between two named options, use a segmented control instead.

**Segmented control** (`Segmented`): two or three named options side by side. Each option is 44px high, with `aria-pressed`, and the group has an `aria-label`. One implementation for every case: role pickers, Orders / Result, Spring / Fall / Winter.

**ChoiceList + Choice**: a ruled list of options, one per row (48px), for longer lists: orders, destinations, powers. The selected row gets ✓. `hint` is the short italic note on the right ("3 places", "Open").

**Tabs**: `tabClass(active)` on a `<button>` with `aria-current="page"`. Underlined, not boxed.

**Sheet**: the only dialog. It locks scrolling, moves focus in, closes on Escape, and returns focus. Use it for a sub-task (pick an order, share a link) or a confirmation. Confirmation pattern:

- Title is the question: "Record a draw?"
- Body says what happens, in `text-sm text-text-2`: "This ends the game for everyone. It can't be undone."
- Buttons in `mt-4 grid gap-2`: the action first, named in full (`danger` if it cannot be undone), then a `ghost` "Cancel".

**Fields**: `inputCls` on every `input` and `select`, with a visible label (`text-sm text-text-2` above it) or an `aria-label`. On a failed submit: set `aria-invalid`, show a `FieldError` under the field, focus the first invalid field (`focusFirstInvalid`). Errors that are not about one field go in `ErrorText`, beside the control that caused them.

**ShareLink**: the only way to hand someone a link: QR code, Share…, Text, Email, Copy link.

**Loading and empty states**: one line of `text-text-2` reading "Loading…", in a `p-5` card when it replaces a whole screen. An empty list is one plain sentence in `text-sm text-text-3`: "No games yet."

## 6. Accessibility

1. **44px hit area** on everything tappable: buttons, links that stand alone, fields, checkbox rows, tabs. Use `min-h-11`. A smaller drawing may sit inside a 44px target (the switch's 28px track; the map's 36px zoom buttons, extended by `before:-inset-1`).
2. **Focus is always visible.** Never add `outline-none` to a control. (The Sheet's container, which is not a control, is the one exception.)
3. **Never color alone.** Powers carry a name or initial, states carry a word or ✓, a selected item carries weight and `aria-pressed`, a failed order carries a cross on the map.
4. **The accessible name contains the visible text.** Add `aria-label` only to add context after the visible words ("Change" becomes "Change Sam"), or when there are no words (‹ and › buttons). Decorative marks (dots, ›, ✓, the seal) get `aria-hidden`.
5. **Say the state.** `aria-pressed` on toggles and segmented options, `aria-expanded` on show/hide buttons, `aria-current="page"` on the active tab, `role="alert"` on errors (built into `ErrorText`), `aria-live="polite"` on the timer and save status.
6. **Dialogs are Sheets.** Do not build another overlay.
7. **Both themes, both sizes.** Check day and night, at 375px and at 1280px, before calling a screen done.

## 7. The map and the powers

- **Piece colors match the physical game** and are the same by day and night. They live in `POWER_COLORS` (`src/map/colors.ts`) and nowhere else.

| Power | Fill | Edge | Letter | Order line |
|---|---|---|---|---|
| Austria | `#b5372c` | `#4d130d` | `#fbf3e6` | `#b5372c` |
| England | `#23397a` | `#0c1636` | `#fbf3e6` | `#23397a` |
| France | `#6ea6d4` | `#1d4a6e` | `#0d2436` | `#3f7fb5` |
| Germany | `#2b2723` | `#000000` | `#fbf3e6` | `#2b2723` |
| Italy | `#3b7a45` | `#173a1d` | `#fbf3e6` | `#3b7a45` |
| Russia | `#f7f2e6` | `#3a332a` | `#2b2520` | `#857a66` |
| Turkey | `#d6a52b` | `#6b4f00` | `#2b2000` | `#b98a12` |

- **A power is never shown by color alone.** Off the map: a swatch drawn with both fill and edge, next to the power's name. In the supply-center strip (`CenterCounts`): a chip with the power's initial (A E F G I R T) and the count. Always list powers in that alphabetical order.
- **On the map:** an army is a block marked A, a fleet a hull marked F. Use `PieceIcon` for the same shapes in lists.
- **Everything else on the map uses `--map-*` variables**, which change with the theme. Owned supply centers are tinted with `--tint-*`; Russia's white also gets a hatch.
- **Anything drawn over the map gets a casing** (`--map-casing` halo) so it reads on any tint.
- **Order lines:** move, a solid arrow; retreat, a dash-dot arrow; support, dashed; convoy, dotted; failed, 50% opacity with a `--map-fail` cross. All in the power's order-line color.
- **Labels** switch by drawn size (`labels="auto"`): shorthand ("Bur") when small, the full name with shorthand under it from 0.8 screen pixels per map unit (a laptop, a TV, a phone zoomed in). Label and piece positions are generated by `npm run map:layout`. Do not place them by hand.
- **The map credit is a license condition** (CC BY-SA 3.0, see `LICENSE-map.md`). It shows on any page that contains `Board`. Do not draw the map another way.

## 8. Voice and wording

The app talks to one player as **you**, in the present tense, the way a patient friend who knows the rules would. It calls itself "the app", never "we". ("We" and "our" are for the group: "Decide when we start", "our Diplomacy game".)

**Terms.** Use the left column only.

| Say | Not | Notes |
|---|---|---|
| power | empire, country, nation | "Pick your power." |
| province | territory, space, region | "Tap an empty province." A sea province is still a province. |
| supply center, center | supply centre, SC | US spelling throughout: center, color. |
| game master | GM, host, admin | Lower case. "GM" only as the tab label. |
| game creator | owner, organizer | The person who made the game. |
| army, fleet, unit | piece, troop | "Piece" only for the physical wooden ones. |
| the board / the map | | The board is the physical one on the table; the map is the one in the app. |
| turn / phase | round | A turn is a season as players live it ("Last turn", "Turn timer"). A phase is one named step ("Spring 1901 retreats"). |
| Spring, Fall, Winter | spring, Autumn | Seasons are capitalized. |
| adjudicate | resolve, process | The rules decide; the app adjudicates. |
| phone / device | | "Phone" for a player's own. "Device" when it may be a computer. |
| tap | click, press | |

**Orders and results** are both set in Courier, and they use different marks.

- **An order, as a player writes it**, is standard shorthand with a spaced hyphen, built by `orderNotation()`: `A Par - Bur`, `F Nth C A Lon - Bel`, `A Mun S A Par - Bur`, `F Nth H`. Wherever a player reads their own orders, the plain line from `orderPlain()` sits under it: "Move to Burgundy".
- **A result**, what happened or what to move on the board, uses an arrow: `F Nth → Hel`, `F Nth → Hel failed`, `F Nth retreated → Hel`, `Move F Nth → Hel`. These are built in `src/engine/summary.ts` (the last-turn card) and `src/engine/checklist.ts` (the board checklist).
- Never an arrow in an order, never a hyphen in a result. Do not write either by hand in a component: call the builders.

**Capitals.** Sentence case for everything: titles, buttons, tabs, labels. Capitals only for the first word, proper nouns (Diplomacy, powers, provinces, seasons) and a tab named in a sentence ("See every order in History").

**Buttons** start with a verb and say what happens: "Create game", "Open table view", "Reset and get a new link". Two to five words. No "OK", "Yes" or "Submit".

**Punctuation.**

- No em dashes. Use a colon or a comma inside a sentence.
- "·" joins bits of metadata: "Spring 1901 · 7 players".
- "+" joins powers one player holds: "England + France". "→" shows a change or a result: "neutral → France", "F Nth → Hel".
- "…" (one character) ends an in-progress label ("Saving draft…") and a placeholder option ("Province…").
- "›" ends a forward link; "‹" starts a back link.
- Full sentences end with a period, including errors and hints. Labels, buttons, pills and titles do not.
- No exclamation marks.
- Digits for all numbers: "2 players", "18 to win", "Each link works once."

**Errors** tell the player what to do, in one sentence, with no blame and no apology.

| Do | Don't |
|---|---|
| "Enter your name." | "Name is required" |
| "Enter whole minutes from 1 to 240." | "Invalid input" |
| "Only the game master can set the timer." | "Permission denied" |
| "A timer is already running. Extend it, or stop it to set a new one." | "Error: timer exists!" |

Never "please", "sorry", "oops", "successfully" or "invalid".

**Hints** sit under a control in `text-xs text-text-3` and say what the current choice does, in one or two sentences. If a choice can be changed, end with "You can change this later."

**Status** is a past participle or a short phrase, no period: "Joined", "Submitted", "Not yet", "Draft saved", "Copied".

**Promises about secrecy** use the same words every time: "Nobody sees anyone's orders until every player has submitted." and "They never see anyone's orders early."

**More do / don't, from the real UI.**

| Do | Don't |
|---|---|
| "Who plays which power" | "Who plays which empire" |
| "Supply centers" | "Supply centres" |
| "the map with every province named" | "the map with every territory named" |
| "No retreat possible: it will be disbanded." | "No retreat possible — it will be disbanded." |
| "Start a game", "Reset board" | "Start a Game", "Reset Board" |
| "Record a draw?" then "End the game as a draw" | "Are you sure?" then "Yes" |
| "Nobody has joined yet." | "No data" |

## 9. Checks before you ship

Paste this once (zsh or bash, from the repo root). `check` searches only the `src` files your branch changed, and skips comment lines and tests:

```bash
check() {
  { git diff --name-only -z --diff-filter=d "$(git merge-base origin/main HEAD)" -- src
    git ls-files -z --others --exclude-standard -- src
  } | grep -zE "${2:-.}" | grep -zvE '__tests__|\.test\.|\.snap$|\.md$' |
    xargs -0 grep -nE -- "$1" /dev/null |
    grep -vE '^[^:]+:[0-9]+:[[:space:]]*(//|\*|/\*|\{/\*)'
}
ui='\.tsx$'
```

Then run:

```bash
check 'text-\[(13|15|17|24|30)px\]' "$ui"                                # use text-xs, text-sm, text-base, text-2xl, text-3xl
check 'rounded(-(md|lg|xl|2xl|3xl|\[[^]]*\]))?["` ]' "$ui"                # only rounded-sm and rounded-full
check '#[0-9a-fA-F]{3,8}\b|bg-white|text-black' 'src/(ui|app)/.*\.tsx$'  # except the QR code and themeColor
check '\b(min-h|h)-(8|9|10)\b' "$ui"                                     # tap targets under 44px (except the map's zoom buttons)
check 'outline-none' "$ui"                                               # except the Sheet container
check '—'                                                                # em dashes, in ui, app, engine and server text
check '[Ee]mpire|[Tt]erritor|[Cc]entre|[Cc]olour'                        # say power, province, center, color
```

Reading the output:

- **Nothing printed** is the goal for lines you wrote.
- **A hit on a line you did not touch** in a file you changed is an old gap from section 10. Fix it if it is small; otherwise leave it and say so in the pull request.
- **The last two checks are about words a player reads.** A hit on a code identifier (a type named `Territory`) is not a wording error.

Then look at the screen in day and night, at phone and laptop width.

## 10. Open gaps

Where the code does not follow this file yet. Fix a row, delete the row. New work follows the rule, not the existing code. Line numbers are from `main` at `20542c8`, 5 December 2026.

| # | Where | What | Rule | Fix |
|---|---|---|---|---|
| 1 | `ui/TableView.tsx:446,450` | Day / Night and Fullscreen buttons are 32px high (`min-h-8`). | 6.1 | Remove `min-h-8`. |
| 2 | `ui/Sandbox.tsx:345,354,395,407,416,424`; `ui/HistoryView.tsx:79`; `ui/GameSandbox.tsx:115`; `ui/Sandbox.tsx:190` | Adjudicator controls and the Orders / Result toggles are 36 to 40px high. | 6.1 | `min-h-11`; use `Segmented` for the toggles. |
| 3 | `ui/GameList.tsx:46`; `ui/LastTurnCard.tsx:75`; `ui/NewGameNames.tsx:281`; `ui/CenterOwners.tsx:14-18` | "Show all", "See every order…", unit chips and owner pickers have no 44px target. | 6.1 | `min-h-11`; text-link style on the first two. |
| 4 | `app/globals.css` | No focus style is defined; only the browser default shows, and it is faint on `accent` fills. | 6.2 | Add `:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px }`. |
| 5 | `ui/NewGameParts.tsx:62,69`; `ui/NewGameNames.tsx:135`; `app/new/page.tsx:55`; `app/g/[code]/admin/page.tsx:119`; `ui/TableView.tsx:461` | "empire", "territory", "Supply centres". | 8 terms | "power", "province", "Supply centers". |
| 6 | `app/page.tsx:19`; `ui/GameSandbox.tsx:143,263` | "Start a Game", "Reset Board". | 8 capitals | Sentence case. Update `e2e/sandbox.spec.ts:88`. |
| 7 | `ui/StatusBar.tsx:57`; `ui/OrdersPanel.tsx:284,449,711,838`; `ui/GameSandbox.tsx:210`; `ui/Sandbox.tsx:226`; `ui/NewGameNames.tsx:174,200,203`; `ui/TableView.tsx:200` | Em dashes in 11 strings in `src/ui`. | 8 punctuation | Colon or comma; "·" in the option lists; "No power yet" for the lone dash. |
| 8 | `engine/adjudicate/explain.ts:81,90,121,126,129,146,161,181,182`; `server/games.ts:42` | Em dashes in 10 verdicts shown in History ("Fails — convoy disrupted", "Illegal — treated as a hold") and in "Time's up — orders are closed." | 8 punctuation | Colon or comma ("Fails: convoy disrupted"); regenerate the DATC explanation snapshots. |
| 9 | `server/games.ts:203`; `server/http.ts:39,41` | "Invalid request.", "Invalid JSON." | 8 errors | Say what to do: "That request couldn't be read. Reload and try again." |
| 10 | `engine/custom.ts:56` | "No unit may be in Italian territory (…)" | 8 terms | "No unit may be in an Italian province (…)". |
| 11 | `app/g/[code]/admin/page.tsx:100,104` | Button reads "New link" but is named "Invite Sam"; "Reset phone" is named "Reset Sam's phone". | 6.4 | "New link for Sam", "Reset phone for Sam". |
| 12 | `ui/NewGameParts.tsx:33,72`; `ui/kit.tsx` (`Choice boxed`); the three Orders / Result toggles; `ui/Sandbox.tsx:354` | Six hand-built side-by-side selectors with three heights and two radii. | 5 Segmented | Move `Segmented` into the kit; use it for all; drop `boxed`. |
| 13 | `app/page.tsx:17,26`; `app/g/[code]/admin/page.tsx:122,125`; `ui/ShareLink.tsx:7` | `<Button>` nested in `<Link>`; secondary button classes copied into `linkBtn`. | 5 Button | Export `buttonClass(variant)` from the kit and put it on the link. |
| 14 | `inputCls` (`ui/NewGameParts.tsx:12`), `ui/Lobby.tsx:21`, `ui/GmPanel.tsx:96`, `app/j/[code]/page.tsx:90`, `ui/Sandbox.tsx:345,584`; unit rows in `ui/Sandbox.tsx`, `ui/GameSandbox.tsx`; `ui/ChecklistBanner.tsx:34`; `ui/CenterOwners.tsx`; `map/Board.tsx:418` | `rounded-xl`, `rounded-lg`, `rounded-md`, `rounded-[3px]` (19 uses); the field class is written out five times. | 4 corners, 5 Fields | `rounded-sm`; move `inputCls` into the kit and use it everywhere. |
| 15 | 30 × `text-[15px]`, 6 × `text-[17px]`, 5 × `text-[13px]`, 3 × `text-[30px]`; off-scale 12, 14, 16, 20, 22 and 36px (about 20 uses); `text-[24px]` in the phase header (`ui/StatusBar.tsx:42,50`) | 19 font sizes where the scale has 9. | 3 scale | Named class where one exists; nearest step otherwise (the phase header stays 24px, written as `text-2xl`). |
| 16 | `ui/GmPanel.tsx:51` | The game master's timer is 36px Newsreader; every other timer is Fraunces. | 3 faces | `font-display text-[26px]`. |
| 17 | `ui/NewGameLobby.tsx:93`; `ui/NewGameNames.tsx:152,189` | Inline errors have no period ("Enter your name"); the same message above the button has one. | 8 punctuation | Add the period. |
| 18 | `HomeLink` in `ui/kit.tsx` (underline on hover only); back links in `ui/OrdersPanel.tsx:512,593,633`; "Hide" / "Show" in `ui/LastTurnCard.tsx`, `ui/ChecklistBanner.tsx` | Text links styled three ways: underlined, underlined on hover, not underlined. | 5 Text link | Always underlined. |
| 19 | `ui/StatusBar.tsx:41,46`; `ui/kit.tsx:162`; `rubric` const in `ui/TableView.tsx:354` | The eyebrow style is written out each time; the table view has its own rubric. | 3 scale | Add an `.eyebrow` class beside `.rubric` in `globals.css`. |
| 20 | `ui/kit.tsx:150` (Sheet backdrop `#1f1a14`), `ui/kit.tsx:90` (switch knob `bg-white`), `ui/TableView.tsx:139-141` (seal), shadow colors in `ui/kit.tsx:157` and `ui/TableView.tsx:320` | Raw colors in components. | 2 | Add `--scrim`, `--knob` and `--shadow` variables; draw the seal with `accent` and `accent-text`. |
| 21 | `ui/ChecklistBanner.tsx:20` | The show/hide button has no `aria-expanded` (the same button in `LastTurnCard` has it). | 6.5 | Add it. |
| 22 | `inputCls` and the other field classes | Field borders use `line` (1.4:1 against `surface`), so a field's edge is hard to see. | 2 contrast | Use `border-line-strong`, or darken that token to reach 3:1. |
| 23 | `app/g/[code]/page.tsx:61`; `ui/HistoryView.tsx:41`; the `Suspense` fallbacks | "Loading…", "Loading game…", "Loading history…" in four different wrappers. | 5 Loading | One "Loading…" pattern. |
| 24 | `app/j/[code]/page.tsx` (two `p-6` cards) | Card padding off the scale. | 4 padding | `p-5`. |
| 25 | `app/globals.css` (`.plate`) | Unused: the `Plate` component replaced it. | 1.6 | Delete. |
