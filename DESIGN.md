---
name: Cipher
description: A local password manager on a midnight ground, where each tag owns a line ink and every login is measured against its rotation date.
colors:
  midnight-enamel: "#0b1638"
  enamel-deep: "#0a1431"
  tile: "#0f1d47"
  tile-raised: "#142555"
  tile-high: "#1b2f68"
  porcelain-ink: "#f4f1e8"
  ink-secondary: "#b3bbd8"
  ink-tertiary: "#929dc0"
  cobalt: "#3d7bff"
  cobalt-fill: "#2f63e0"
  cobalt-strong: "#2856c8"
  signal-green: "#22c56f"
  signal-amber: "#f5a524"
  signal-red: "#ff6b73"
  signal-red-fill: "#d92631"
  no-line-grey: "#8590b4"
  line-violet: "#9d6bff"
  line-teal: "#12b5a5"
  line-magenta: "#e2489b"
  line-sky: "#2fb2ec"
  line-ochre: "#c98a4b"
  line-periwinkle: "#6f7cff"
  line-jade: "#3fbf9f"
  porcelain-day: "#eef1f8"
  day-tile: "#ffffff"
  day-ink: "#0e1a3f"
  day-signal-green: "#0f9a52"
  day-signal-amber: "#985a00"
  day-signal-red: "#d4202c"
typography:
  hero-figure:
    fontFamily: "Hanken Grotesk, Inter, Segoe UI, sans-serif"
    fontSize: "40px"
    fontWeight: 900
    lineHeight: 1
    letterSpacing: "-0.03em"
  display:
    fontFamily: "Hanken Grotesk, Inter, Segoe UI, sans-serif"
    fontSize: "32px"
    fontWeight: 900
    lineHeight: 1
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "Hanken Grotesk, Inter, Segoe UI, sans-serif"
    fontSize: "30px"
    fontWeight: 900
    lineHeight: 1.05
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Hanken Grotesk, Inter, Segoe UI, sans-serif"
    fontSize: "17px"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  figure:
    fontFamily: "Hanken Grotesk, Inter, Segoe UI, sans-serif"
    fontSize: "18px"
    fontWeight: 800
    letterSpacing: "-0.01em"
    fontFeature: "\"tnum\""
  label:
    fontFamily: "Hanken Grotesk, Inter, Segoe UI, sans-serif"
    fontSize: "13px"
    fontWeight: 800
    lineHeight: 1
  body:
    fontFamily: "Inter, Segoe UI Variable Text, Segoe UI, system-ui, sans-serif"
    fontSize: "13.5px"
    fontWeight: 400
    lineHeight: 1.45
    fontFeature: "\"cv11\", \"ss01\""
  credential:
    fontFamily: "Cascadia Mono, Cascadia Code, Consolas, monospace"
    fontSize: "15px"
    fontWeight: 500
    letterSpacing: "0.03em"
rounded:
  sm: "8px"
  md: "11px"
  lg: "15px"
  xl: "20px"
  pill: "999px"
spacing:
  xs: "6px"
  sm: "10px"
  md: "14px"
  lg: "22px"
  xl: "26px"
components:
  button-primary:
    backgroundColor: "{colors.cobalt-fill}"
    textColor: "{colors.porcelain-ink}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "0 15px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.cobalt-strong}"
  button-secondary:
    backgroundColor: "{colors.tile}"
    textColor: "{colors.porcelain-ink}"
    rounded: "{rounded.md}"
    padding: "0 15px"
    height: "36px"
  button-secondary-hover:
    backgroundColor: "{colors.tile-raised}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink-secondary}"
    rounded: "{rounded.md}"
    height: "36px"
  chip:
    backgroundColor: "transparent"
    textColor: "{colors.ink-secondary}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "30px"
  chip-active:
    backgroundColor: "{colors.porcelain-ink}"
    textColor: "{colors.midnight-enamel}"
  input:
    backgroundColor: "{colors.enamel-deep}"
    textColor: "{colors.porcelain-ink}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "40px"
  nav-item-active:
    backgroundColor: "{colors.tile-raised}"
    textColor: "{colors.porcelain-ink}"
    rounded: "{rounded.md}"
    padding: "0 11px"
    height: "38px"
  tile-card:
    backgroundColor: "{colors.tile}"
    rounded: "{rounded.xl}"
    padding: "16px 18px"
  register-entry:
    backgroundColor: "transparent"
    textColor: "{colors.porcelain-ink}"
    rounded: "{rounded.md}"
    height: "56px"
  site-tile:
    typography: "{typography.label}"
    rounded: "10px"
    size: "34px"
  rail-row:
    backgroundColor: "transparent"
    textColor: "{colors.ink-secondary}"
    rounded: "{rounded.sm}"
    padding: "0 8px"
    height: "34px"
  station-avatar:
    backgroundColor: "{colors.porcelain-ink}"
    textColor: "{colors.midnight-enamel}"
    rounded: "{rounded.pill}"
    size: "34px"
---

# Design System: Cipher

## Overview

**Creative North Star: "Night Metro"**

Cipher keeps the palette of a transit map after dark, not its diagrams. Each tag owns a line ink; each login carries that ink on a small tile; each password has a lifetime that runs from the day it was changed to the day it is due, and the app's job is to say plainly which ones need attention next. The ground is midnight-blue enamel with porcelain-white ink, and a porcelain day theme keeps every role so the vault reads the same at noon. Colour lives in dots, tiles, pills and figures, never in large fields: surfaces stay quiet tiles on hairlines so the inks and the three status signals carry all the meaning.

Plain words beat metaphor wherever someone scans. Tags live on their own page and in a tag menu on the register's filter row, not in the sidebar. The register groups logins under plain headings (a dot and the tag name; Overdue in red with a clock) and marks each row with a site-initial tile tinted in its tag's ink. The right rail is one health card whose rows say Overdue, Due soon, Weak, Reused and Don't care, each a filter. The open login's signature is the rotation lifetime bar: Changed on the left, Due on the right, a Today marker riding above, and the late stretch striped red. The Health view uses the same plain rows and words at full width.

Type is chunky and confident where it carries figures and names (Hanken Grotesk at 800 to 900) and plain where it is read (Inter). The world refuses the category's grey list with a single blue accent; it also refuses Motion's game-like look, staying calm and trustworthy.

**Key Characteristics:**
- Midnight-blue enamel ground (night) and porcelain ground (day) with identical token roles.
- Tags carry an ink (one of eight assigned automatically, or one of twelve the user picks) and optionally an icon; untagged logins use a grey "no line". A login can carry several tags; the first is its main tag and sets its tile ink and group.
- Red, amber and green each mean exactly one thing: overdue or danger, due soon or caution, healthy.
- Hanken Grotesk 800 to 900 for titles, pills, counts and day figures; Inter for everything read.
- Rounded tiles (11 to 20px) on 1px hairlines; pills fully round; logins marked by 10px-radius site-initial tiles in their tag's ink.
- No decorative animation: motion is functional only (fades, rises, press, toggle, bar fills).

## Colors

A dark enamel ground with porcelain ink, a user-picked accent for action and focus, three status signals with fixed meanings, and eight line inks that never borrow a status hue.

### Primary
- **Cobalt** (#3d7bff; fill #2f63e0, hover #2856c8): the default accent. Drives the primary button, focus rings, selection, caret, range fill, active nav icon and switch-on state. The user may swap it from the accent picker (Cobalt, Emerald, Sky, Amber, Rose); each accent supplies its own `--accent`, `--accent-fill`, `--accent-strong` and `--on-accent` so text on the fill stays legible. Soft (17%), line (55%) and ink (62% toward text) mixes derive from it.

### Status signals
- **Signal Red** (#ff6b73 ink, #d92631 fill; day #d4202c): overdue and danger only. Breached logins (row icon, badge, counts, section), the Overdue heading, late day figures, nonzero Overdue and Weak counts on the rail, the overdue lifetime bar (figure, Today marker, striped late stretch), the soft nav alert count, Overdue and Weak counts on the Health board and its section headings, destructive buttons, form errors.
- **Signal Amber** (#f5a524; day ink #985a00): due soon and caution. Due-soon day figures, nonzero Due soon and Reused counts on the rail, the due-soon lifetime bar (figure, used stretch, Today marker), Due soon and Reused counts on the Health board and its section headings, warn banners.
- **Signal Green** (#22c56f; day #0f9a52): healthy. Strong meters, the health score and bar (rail and Health view) when good, satisfied requirements, the quick-access status dot.

### Line inks (tags)
- **Cobalt Line** (#3d7bff), **Violet Line** (#9d6bff), **Teal Line** (#12b5a5), **Magenta Line** (#e2489b), **Sky Line** (#2fb2ec), **Ochre Line** (#c98a4b), **Periwinkle Line** (#6f7cff), **Jade Line** (#3fbf9f): assigned in tag order by `lineColor()` from `LINE_INKS`, hashed when a tag is unknown, unless the tag has its own colour from `TAG_COLORS` (the same family plus fuchsia, rose, sand and slate; still no red, amber or green). Used for the tag menu, the register group-heading dot or icon, the site tile (ink at 22% over the tile, initial mixed 45% toward text), the tag pill in the open login's header (18% fill, ink mixed 58% toward text), the popup's station avatar ring, the tag picker chips and the Tags page cards. The lifetime bar does not use line ink: it measures time, not tags.
- **No Line Grey** (#8590b4; day #8a94b3): untagged logins.

### Neutral
- **Midnight Enamel** (#0b1638): page ground, under a cobalt radial wash at the top.
- **Enamel Deep** (#0a1431): input wells, segmented-control trough, popup footer, sidebar tint.
- **Tile / Tile Raised / Tile High** (#0f1d47 / #142555 / #1b2f68): card, hover and selected, and bar-trough/badge/scrollbar fills.
- **Porcelain Ink** (#f4f1e8): primary text and station discs. **Ink Secondary** (#b3bbd8) and **Ink Tertiary** (#929dc0): supporting and quiet text.
- Hairlines are porcelain at 8.5% (`--border`) and 16% (`--border-strong`).
- Day theme maps the same roles to Porcelain Day (#eef1f8), white tiles, #dde2ee and #c7cee0 hairlines, and Day Ink (#0e1a3f).

### Named Rules
**The One Meaning Rule.** Red is overdue or danger, amber is due soon or caution, green is healthy, and nothing else may wear them; line inks are chosen to stay clear of all three.

**The Night Rail Rule.** The left rail stays midnight (#0e1a3f) in the day theme too, so the active nav icon always reads as a lit point on a dark board.

**The Colour Lives in Inks Rule.** Surfaces are neutral tiles; colour appears only in tag dots, site tiles, pills, figures, the lifetime bar's status states and the accent action.

## Typography

**Display Font:** Hanken Grotesk (variable, self-hosted, fallback Inter, Segoe UI). Chunky geometric grotesk at 800 to 900 for titles, pills, counts, keycaps and every figure; this is the signage voice.
**Body Font:** Inter (variable, self-hosted, fallback Segoe UI Variable Text, system-ui) with `cv11` and `ss01`. Intentional: it is the reading face beside the display face.
**Mono Font:** Cascadia Mono (fallback Cascadia Code, Consolas) for credentials, generated passwords and event names; digits and symbols in generated passwords take `--pw-digit` (blue) and `--pw-symbol` (orange).

### Hierarchy
- **Hero Figure** (900, 34 to 40px, 1, -0.03em): the lifetime bar's "40 days left" or "2 months late" at 34px, tinted by status; the rail health score at 40px and the Health view score at 56px.
- **Display** (900, 32px, 1, -0.03em): page titles in the top bar.
- **Headline** (900, 30px, 1.05, -0.025em): the open login's host; drops to 23px for long hosts and breaks at dots.
- **Title** (800, 15 to 18px, -0.01em): card, tile, section and modal headings (modal 22px at 900).
- **Figure** (800, 15 to 18px, tabular): right-aligned days figure on register rows and Due next rows, with a 12px unit (d, mo, y) in tertiary ink; rail status counts at 15px.
- **Label** (800, 12 to 13px): pills, chips, group headings, side captions, lifetime-bar stop names, table headers. Never uppercase, never tracked. Quiet counts beside a name (tag counts, group counts) drop to Inter 12px in tertiary ink.
- **Body** (400 to 600, 13.5px, 1.45): rows, descriptions, fields. Row titles 600 at 14px; sub-lines 12.5px tertiary.

### Named Rules
**The Signage Weight Rule.** Anything a user scans for (a count, a day figure, a status word, a title) is Hanken Grotesk at 800 or 900; anything they read is Inter.

## Layout

The main window is a fixed grid: a 236px left rail, then a main column with a 76px top bar (title, subtitle, search, primary action). The left rail holds the five primary views at the top (Passwords, Secure notes, Tags, Generator, Health) and a footer with the secondary views (Activity, Settings), a one-line quick-access row and the account row. The Passwords view splits into register (320 to 380px), open login (fluid, content capped at 760px) and a 290px right rail of two tiles. Below 1320px the right rail hides; below 1180px the title subtitle hides; below 1100px the left rail collapses to 68px icons with badge counts pinned to the icon.

Register rows are 56px with a 34px site-tile column; group headings are sticky with a fade to the ground. Gutters are 22 to 26px at the window edge; tiles and cards stack 14px apart; inner card padding is 16 to 22px. The quick-access popup is a frameless 18px-radius window: drag-region search head, detected-site chip, 54px result rows, a keyboard legend footer at 46px.

## Elevation & Depth

Mostly flat tonal layering: ground, tile, raised tile, high tile, separated by 1px hairlines. Shadows are reserved for things that float.

**Shadow Vocabulary**
- **Float Large** (`0 28px 60px -18px rgba(2,6,20,.75), 0 0 0 1px rgba(236,233,222,.06)`; day `0 28px 60px -20px rgba(14,26,63,.3), 0 0 0 1px rgba(14,26,63,.06)`): lock card and modals.
- **Float Medium** (`0 12px 28px -12px rgba(2,6,20,.7)`): toasts and the hovered note card.
- **Action Lift** (`0 6px 14px -8px rgba(2,6,20,.55)`): primary button only.
- **Marker** (`0 2px 6px -2px rgba(2,6,20,.6)`): the Today marker on the lifetime bar.
- **Focus Halo** (`0 0 0 3px var(--accent-soft)`): focused inputs and search.

### Named Rules
**The Hairline Rule.** Tiles separate by tone and a 1px hairline, not by shadow; a shadow means the thing is floating above the page.

## Shapes

Generous, consistent rounding: 8px small controls, rail rows and small site tiles, 10px site tiles, 11px buttons, inputs, rows and nav, 15px banners and inner panels, 16px the large site tile, 20px cards, tiles, modals and the lifetime card. Pills (chips, badges, tag pills) are fully round. Tags show as 8px dots in lists and an 18 by 6px rounded dash on Settings tag pills. Bars (lifetime, health, meter) are 6 to 8px fully rounded. The station disc (a porcelain circle ringed in line ink) survives only as the quick-access popup's avatar and the range thumb. Dashed borders appear only for "create new" affordances; diagonal red stripes mark the late stretch of an overdue lifetime bar.

## Components

### Buttons
Signage-weight labels on rounded slabs. 36px tall, 11px radius, Hanken Grotesk 700 at 13.5px; small 30px/8px, large 44px.
- **Primary:** accent fill with on-accent text and the action lift; hover to accent-strong.
- **Secondary:** tile fill, strong hairline; hover to raised tile.
- **Ghost:** transparent, secondary ink; hover raised tile.
- **Danger:** red soft fill with red ink; hover to solid red fill with white.
- Press nudges 1px down at 99% scale; disabled at 50% opacity; focus is a 2px accent outline offset 2px.

### Chips and filters
Pills 30px tall, strong hairline, secondary ink, a chunky tabular count. Active flips to porcelain fill with enamel text.

### Badges
24 to 26px pills at 800 for small inline states (Weak, Reused, Don't care in the open login's header). Status counts are never pills: they are Hanken Grotesk figures in the status colour, quiet tertiary at zero.

### Inputs
40px wells, 11px radius, strong hairline, enamel-deep fill (white in day). Focus turns the border accent with a 3px accent-soft halo. Switches are 40 by 23px; the range is a 6px line whose thumb is a station disc ringed in accent.

### Navigation
Left rail: 38px primary nav items, no counts (the top bar already says how many are saved); active is raised tile with a hairline inset and accent icon. Health alone carries a count: a soft red pill (red at 15% with red ink). The footer holds Activity and Settings as 34px tertiary-ink items, then a single 38px quick-access row (status dot, "Quick access", small keycaps), then the account row.

### Brand mark
The app icon and the in-app mark are one drawing (`desktop/assets/icon.svg`): a midnight-blue rounded tile (night ground deepening downward) holding a thick accent-blue "C" ring, open to the right with round ends, and a porcelain keyhole at its centre. The ring's gradient runs from pale blue at the top left to the accent and a deeper blue at the bottom right. Sizes of 32px and under use bolder strokes and a larger keyhole so the mark still reads in the tray. The mark is never recoloured with status or tag inks; it sits on the boot screen, the lock card (60px) and the sidebar (34px).

### Lock screen and lockout
One centred card on the night ground: the mark, "Unlock Cipher", the master password field, the Unlock button and a "Forgot your master password?" link. After five wrong passwords the field and button disable and a live countdown replaces the error ("Too many wrong attempts. Try again in 0:28."), with the button reading "Try again in 0:28". The wait doubles with each further miss (30 s, 1 min, 2 min, up to an hour), and the quick-access popup shows the same countdown. Two tries before the first wait, the error warns how many are left.

### First-run tour
Shown once, the first time the vault opens, and again from Settings → Help. The screen dims under the scrim; the element being explained sits in a spotlight ringed in the accent (15px radius), and a 380px card beside it carries a 40px brand-gradient icon tile (the icon ring's pale-to-deep blue), a "3 of 10" overline, a Hanken Grotesk 800 title, a short Inter paragraph, and a foot with "Skip tour", progress dots (the current one a 16px accent dash) and Back / Next buttons. Steps with no target, and the welcome and closing cards, centre the card with a larger icon. Arrow keys, Enter and Esc drive it. A step whose target is hidden (the right rail in a narrow window) is dropped rather than shown without its spotlight.

### Register (signature)
Logins grouped under plain sticky headings: an 8px ink dot (or the tag's icon on an 18px ink-tinted square), the tag name at 800 in secondary ink, and a quiet count. Logins group by main tag; while the tag menu filters to one tag, every row groups under that tag. Each 56px row has a 34px site tile (the site's initial at 900 on the tag's ink at 22%, 10px radius), title and username, red and amber flag dots for weak and reused, and a right-aligned day figure. Due-soon figures turn amber. Overdue rows sit first under a red "Overdue" heading with a clock icon; they look like every other row except the red "late" figure, with no boxes or row tint. Don't-care rows drop to tertiary ink with the tile at half opacity and a moon in place of the figure. Selected rows get the raised tile and an accent-line inset.

### Rotation lifetime bar (signature)
A 20px-radius tile: the hero figure ("40 days left", "2 months late") with the Change password button beside it when due soon or overdue, then one plain sentence ("Due on Jan 26, 2027. 83% of its 8-month life used."). Below, an 8px bar on a linear time scale (no compression, no month ticks) from the change date to the due date. The used stretch is porcelain-grey ink on a healthy login and amber when due soon. A 14px Today marker (a dot with a short stem, ringed in the tile colour) sits on the bar with its label above. Changed and Due hang below at their ends. Overdue logins stretch the scale to today: the used stretch turns tertiary grey, a thin ink notch marks Due, and the stretch past Due is striped red; when Due would crowd Changed (under 24% of the way), the two merge into one label. A hairline-topped note at the foot says when Motion reminds (or reminded) you. Don't-care logins show "Not tracked" instead of a bar.

### Right rail and Health board
The rail is two tiles. The health tile opens with the score as a 40px hero figure tinted by tone, the grade and "Vault health" beside it, and a chevron to the Health view; a 6px bar fills to the score in the same tone. Below, 34px rows read Breached (once a breach check has run), Overdue, Due soon, Weak, Reused and Don't care, each with a 15px count: red or amber when nonzero, quiet tertiary when zero, and Don't care always quiet. Each row filters the register; the active one takes the raised tile and a hairline inset, and clicking it again clears the filter. The second tile, Due next, lists the next three logins with a small site tile, the host and a day figure. The Health view repeats the same pieces at full width: a hero card with the score at 56px, the grade, an 8px bar, a headline ("8 logins need attention") and one explanatory paragraph, with the status rows in a 280px column to the right (stacked beneath below 1100px). Rows with a count jump to their section; zero rows are disabled; Don't care opens the register filtered to those logins. Between the hero and the sections sits the breach-check card (see below). Sections follow in urgency order (Found in data breaches, Overdue, Weak, Reused, Due soon), each a card with a plain title, a coloured count, a one-line hint and 56px rows: site tile, host and username, a status figure ("859K×", "1.1y late", "12/100", "12d left") and View / Change buttons. Reused logins sit in groups headed "Same password on N logins".

### Breach-check card
A 20px-radius tile with a 38px accent-soft icon square, a title and one line of copy, and the button on the right. Before the first check it says what is sent ("only the first 5 characters of each password's SHA-1 hash", to Have I Been Pwned) and the button is primary ("Check now"). After a check it shows when it last ran, how many new or changed passwords are unchecked, and a secondary "Check again"; the privacy note moves into a dotted-underline tooltip. While running, the button reads "Checking…" and is disabled. A breached login also shows a red alert icon among its row flags and a "Breached" badge in the open login's header.

### Change-password flow
A wide modal titled "Change password for {site}" with four numbered steps on 26px circles: open the site's `/.well-known/change-password` page (or its homepage), copy the current password, take a freshly generated 20-character password (editable, regenerate button, strength meter, copy), and save. The opening line promises the old password moves to history. Opened from the lifetime bar's "Change password" button, the refresh icon in the open login's header, and every "Change" button on Health. Numbers are used here because the order matters.

### Several accounts on one site
When a site has more than one login, the open login's header adds its username under the domain, and a strip above the lifetime bar reads "N accounts on {site}" with one pill per account (accent-soft for the open one) to jump between them. Labels that would otherwise be ambiguous name the account: the change-password title and toast ("kim@mail.test on mailbox.test") and a second line in Due next.

Logins are never merged automatically. When logins on one site share a password, a stacked info banner asks "Same account, different sign-ins?", explains that a merged login has a single password, and offers Merge or "They're separate accounts" (remembered, so it never asks again for that group). A login with several usernames shows a ghost "Split" button in its username row: a modal gives each username its own login and lets it keep the current password or one from history ("Show passwords" reveals them), so an account overwritten by a shared change gets its own password back. The change-password flow on such a login first asks "Which account are you changing?" with nothing pre-selected; picking one splits it off before saving.

### Tags page
Cards in an auto-fill grid (min 290px), tags in use first by login count. Each card has a 3px top edge in the tag's ink, a 40px ink-tinted icon square, the name at 17px/800 and its description, three figures (logins, health score tinted by tone or a dash when every login is don't care, and need attention), rule chips ("Rotate every 3 months", "Don't care", "Auto: bank, shop") and a ghost "View logins" link that opens the register filtered to that tag. A "No tag" card counts untagged logins. Tags nothing uses yet sit below as a compact row of chips under "Not used yet". When any tag has auto-tag words, a bar above the grid offers "Apply to existing logins".

The tag editor opens from a card: a live preview (pill and group heading), name and description, colour swatches (an "A" dashed swatch for automatic, then the twelve inks), an icon grid (a dot, then twenty icons), a Rotation segmented control (ML lifetime / Fixed schedule with a day field and 30-day to 1-year presets / Don't care) with one line explaining the choice, and Auto-tag words with a checkbox to tag the matching existing logins now. Merge into another tag and Delete sit below a hairline. Rules: a fixed schedule overrides the ML lifetime; a login with several tags follows the shortest schedule; Don't care on any tag wins. The open login says when a tag sets its rotation ("Every 3 months (Finance tag)"), and its don't-care button is disabled when a tag rule sets it.

### Tag menu and picker
On the register's filter row, a chip with a native select ("All tags", each tag with its count, "No tag") filters by tag; when active it takes the tag's ink and icon and an × chip clears it. Picking tags (login editor, bulk Tag) uses toggle chips in each tag's ink, picked ones first and checked, plus a dashed "New tag" chip. The login editor suggests tags from auto-tag words while you type a new site, until you pick your own. Bulk Tag has Add tags and Remove tags modes.

### Select mode (bulk actions)
A "Select" chip at the end of the register's filter row (or Ctrl+click on a row) turns rows' site tiles into 22px checkboxes; Shift+click picks a range, Ctrl+A picks everything visible, Esc leaves. Picked rows take the accent-soft fill and an accent-fill checkbox. A raised bar above the list shows the count, "Select all N" and "Clear", then Tag, Don't care (or Track again when every pick is already don't care) and a danger Delete. Selection never includes rows hidden by a filter or search, and Delete always confirms with the sites it names.

### Site tile
A rounded square (10px radius) carrying the site's initial at 900 on the tag's ink at 22% over the tile, the initial mixed 45% toward text. 26px (Due next), 34px (register and Health issues) and 56px at 16px radius (open login header).

### Station avatar
Popup only: a porcelain disc with a 4px ring in the login's line ink and a 900-weight initial.

### Toasts, kbd, meter
Toasts float bottom-centre on the raised tile with float-medium and a status-coloured icon. Keycaps are 24px rounded tiles at 800 with a 2px under-edge. The strength meter is four 7px line segments lit in the status colour.

### Quick-access popup
Same tokens: search well 44px at 13px radius, detected-site chip in accent fill, 54px result rows with a pill-shaped Fill button in accent fill, section labels at 800, and a footer legend of keycaps.

## Do's and Don'ts

### Do:
- **Do** keep red (#ff6b73 / #d92631), amber (#f5a524) and green (#22c56f) for overdue, due soon and healthy only, in both themes.
- **Do** give every tag an ink from `LINE_INKS` or `TAG_COLORS`, and untagged logins the no-line grey (#8590b4).
- **Do** set titles, pills, counts and figures in Hanken Grotesk 800 to 900, and body copy in Inter 13.5px.
- **Do** use the plain status names (Breached, Overdue, Due soon, Weak, Reused, Don't care) everywhere status appears: the register, the right rail, the Health view and filters.
- **Do** separate tiles with tone and 1px hairlines; reserve shadows for floating layers.
- **Do** let the accent drive only the primary action, focus, selection and active state, and pair each accent with its own `--on-accent`.
- **Do** keep the left rail midnight in the day theme.
- **Do** keep internal ids `valtr.theme`, `valtr.accent` and the accent key `indigo` (drawn as Cobalt) for saved-preference compatibility.
- **Do** keep motion functional (fades, rises, press, toggle, bar fills on `cubic-bezier(.16,1,.3,1)`), and honour reduced motion.

### Don't:
- **Don't** give a tag a red, amber or green line ink.
- **Don't** fill large surfaces with colour, or tint whole rows by status; colour belongs to dots, tiles, pills and figures.
- **Don't** add uppercase tracked kickers or eyebrows above titles; captions are 800-weight sentence case.
- **Don't** load fonts or assets from a CDN; Hanken Grotesk and Inter ship in `web_ui/fonts`.
- **Don't** add decorative animation; motion stays functional (fades, rises, press, toggle, fills).
- **Don't** bring back metro diagrams (tracks between rows, station rings, trains, compressed scales), service nicknames (Suspended, Faulty, Crowded) or progress rings; they read as clutter.
- **Don't** show real user data in mocks or screenshots; use invented sites and usernames.
