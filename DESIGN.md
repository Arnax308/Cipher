---
name: Cipher
description: A local password manager drawn as a night metro network, where every login rides its tag's line toward its rotation date.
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
  service-pill-suspended:
    backgroundColor: "{colors.signal-red-fill}"
    textColor: "#ffffff"
    rounded: "{rounded.pill}"
    padding: "0 11px"
    height: "26px"
  line-pill-overdue:
    backgroundColor: "{colors.signal-red-fill}"
    textColor: "#ffffff"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "26px"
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
  station-avatar:
    backgroundColor: "{colors.porcelain-ink}"
    textColor: "{colors.midnight-enamel}"
    rounded: "{rounded.pill}"
    size: "34px"
---

# Design System: Cipher

## Overview

**Creative North Star: "Night Metro"**

Cipher draws a password vault as a transit network after dark. Each tag is a line in its own ink; each login is a station on that line; each password rides from the day it was changed toward the day it is due, and the app's job is to say which ones arrive next. The ground is midnight-blue enamel with porcelain-white ink, and a porcelain day theme keeps every role so the network reads the same at noon. Colour lives in lines, pills, stations and figures, never in large fields: surfaces stay quiet tiles on hairlines so the inks and the three status signals carry all the meaning.

The vocabulary is literal and consistent. Tags are "lines" in the rail legend. The register groups logins under line-coloured heading pills with a vertical track and station discs. Health is a service-status board: Overdue is "Suspended", Due soon is "Delayed", Weak is "Faulty", Reused is "Crowded", Don't care is "Out of service", and a clean status reads "Good service". The open login's signature is the rotation journey map: a line from Changed through the Motion heads-up to Due, with a train parked at today.

Type is chunky and confident where it carries figures and names (Hanken Grotesk at 800 to 900) and plain where it is read (Inter). The world refuses the category's grey list with a single blue accent; it also refuses Motion's game-like look, staying calm and trustworthy.

**Key Characteristics:**
- Midnight-blue enamel ground (night) and porcelain ground (day) with identical token roles.
- Tags drawn as metro lines in eight reserved inks; untagged logins ride a grey "no line".
- Red, amber and green each mean exactly one thing: overdue or danger, due soon or caution, healthy.
- Hanken Grotesk 800 to 900 for titles, pills, counts and day figures; Inter for everything read.
- Rounded tiles (11 to 20px) on 1px hairlines; pills fully round; stations are porcelain discs ringed in line ink.
- One authored motion moment: the train arriving on the journey map.

## Colors

A dark enamel ground with porcelain ink, a user-picked accent for action and focus, three status signals with fixed meanings, and eight line inks that never borrow a status hue.

### Primary
- **Cobalt** (#3d7bff; fill #2f63e0, hover #2856c8): the default accent. Drives the primary button, focus rings, selection, caret, range fill, active nav icon and switch-on state. The user may swap it from the accent picker (Cobalt, Emerald, Sky, Amber, Rose); each accent supplies its own `--accent`, `--accent-fill`, `--accent-strong` and `--on-accent` so text on the fill stays legible. Soft (17%), line (55%) and ink (62% toward text) mixes derive from it.

### Status signals
- **Signal Red** (#ff6b73 ink, #d92631 fill; day #d4202c): overdue and danger only. The Overdue section, "Suspended" and "Faulty" pills, late day figures, the overdue journey, the nav alert count, destructive buttons, form errors.
- **Signal Amber** (#f5a524; day ink #985a00): due soon and caution. "Delayed" and "Crowded" pills, due-soon day figures and journey figure, warn banners. On the journey map amber appears only when the login is due soon (figure, train, Today label).
- **Signal Green** (#22c56f; day #0f9a52): healthy. Strong meters, the health ring when good, satisfied requirements, the quick-access status dot.

### Line inks (tags)
- **Cobalt Line** (#3d7bff), **Violet Line** (#9d6bff), **Teal Line** (#12b5a5), **Magenta Line** (#e2489b), **Sky Line** (#2fb2ec), **Ochre Line** (#c98a4b), **Periwinkle Line** (#6f7cff), **Jade Line** (#3fbf9f): assigned in tag order by `lineColor()` from `LINE_INKS`, hashed when a tag is unknown. Used for the legend dash, the line heading pill (18% fill, ink mixed 58% toward text), the register track, station rings, avatar ring, journey rail and tag pills.
- **No Line Grey** (#8590b4; day #8a94b3): untagged logins.

### Neutral
- **Midnight Enamel** (#0b1638): page ground, under a cobalt radial wash at the top.
- **Enamel Deep** (#0a1431): input wells, segmented-control trough, popup footer, sidebar tint.
- **Tile / Tile Raised / Tile High** (#0f1d47 / #142555 / #1b2f68): card, hover and selected, and track/badge/scrollbar fills.
- **Porcelain Ink** (#f4f1e8): primary text and station discs. **Ink Secondary** (#b3bbd8) and **Ink Tertiary** (#929dc0): supporting and quiet text.
- Hairlines are porcelain at 8.5% (`--border`) and 16% (`--border-strong`).
- Day theme maps the same roles to Porcelain Day (#eef1f8), white tiles, #dde2ee and #c7cee0 hairlines, and Day Ink (#0e1a3f).

### Named Rules
**The One Meaning Rule.** Red is overdue or danger, amber is due soon or caution, green is healthy, and nothing else may wear them; line inks are chosen to stay clear of all three.

**The Night Rail Rule.** The left rail stays midnight (#0e1a3f) in the day theme too, so the line legend always reads as a lit map on a dark board.

**The Colour Lives in Lines Rule.** Surfaces are neutral tiles; colour appears only in lines, pills, stations, figures and the accent action.

## Typography

**Display Font:** Hanken Grotesk (variable, self-hosted, fallback Inter, Segoe UI). Chunky geometric grotesk at 800 to 900 for titles, pills, counts, keycaps and every figure; this is the signage voice.
**Body Font:** Inter (variable, self-hosted, fallback Segoe UI Variable Text, system-ui) with `cv11` and `ss01`. Intentional and recorded in the detector's ignore list: it is the reading face beside the display face.
**Mono Font:** Cascadia Mono (fallback Cascadia Code, Consolas) for credentials, generated passwords and event names; digits and symbols in generated passwords take `--pw-digit` (blue) and `--pw-symbol` (orange).

### Hierarchy
- **Hero Figure** (900, 40px, 1, -0.03em): the journey's "9 days" or "6d late", tinted by status. Health ring score uses the same weight.
- **Display** (900, 32px, 1, -0.03em): page titles in the top bar.
- **Headline** (900, 30px, 1.05, -0.025em): the open login's host; drops to 23px for long hosts and breaks at dots.
- **Title** (800, 15 to 18px, -0.01em): card, tile, section and modal headings (modal 22px at 900).
- **Figure** (800, 17 to 18px, tabular): right-aligned days figure on register rows and arrivals, with a 12px unit (d, mo, y) in tertiary ink.
- **Label** (800, 12 to 13px): pills, chips, counts, side captions, table headers. Never uppercase, never tracked.
- **Body** (400 to 600, 13.5px, 1.45): rows, descriptions, fields. Row titles 600 at 14px; sub-lines 12.5px tertiary.

### Named Rules
**The Signage Weight Rule.** Anything a user scans for (a count, a day figure, a status word, a title) is Hanken Grotesk at 800 or 900; anything they read is Inter.

## Layout

The main window is a fixed grid: a 236px left rail, then a main column with a 76px top bar (title, subtitle, search, primary action). The Passwords view splits into register (320 to 380px), open login (fluid, content capped at 760px) and a 290px right rail of tiles. Below 1320px the right rail hides; below 1180px the title subtitle hides; below 1100px the left rail collapses to 68px icons with badge counts pinned to the icon.

Register rows are 56px with a 30px track column; line headings are sticky with a fade to the ground. Gutters are 22 to 26px at the window edge; tiles and cards stack 14px apart; inner card padding is 16 to 22px. The quick-access popup is a frameless 18px-radius window: drag-region search head, detected-site chip, 54px result rows, a keyboard legend footer at 46px.

## Elevation & Depth

Mostly flat tonal layering: ground, tile, raised tile, high tile, separated by 1px hairlines. Shadows are reserved for things that float.

**Shadow Vocabulary**
- **Float Large** (`0 28px 60px -18px rgba(2,6,20,.75), 0 0 0 1px rgba(236,233,222,.06)`; day `0 28px 60px -20px rgba(14,26,63,.3), 0 0 0 1px rgba(14,26,63,.06)`): lock card and modals.
- **Float Medium** (`0 12px 28px -12px rgba(2,6,20,.7)`): toasts and the hovered note card.
- **Action Lift** (`0 6px 14px -8px rgba(2,6,20,.55)`): primary button only.
- **Train** (`0 4px 10px -3px rgba(2,6,20,.55)`): the train on the journey map.
- **Focus Halo** (`0 0 0 3px var(--accent-soft)`): focused inputs and search.

### Named Rules
**The Hairline Rule.** Tiles separate by tone and a 1px hairline, not by shadow; a shadow means the thing is floating above the page.

## Shapes

Generous, consistent rounding: 8px small controls, 11px buttons, inputs, rows and nav, 15px banners and inner panels, 20px cards, tiles, modals and the journey. Pills (chips, badges, line pills, tag pills, service pills) are fully round. Stations are circles: a porcelain disc with a thick ring of line ink (4 to 6px). Lines are thick rounded bars (5 to 7px). The legend and tag pills use a 22 by 6px rounded dash as the line swatch. Dashed borders appear only for "create new" affordances and the overrun on an overdue journey.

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

### Service pills and badges
24 to 26px pills at 800. Suspended and Faulty use the solid red fill with white; Delayed and Crowded use amber soft fill with amber ink; Out of service uses the high tile; Good service is an outlined ghost pill in tertiary ink.

### Inputs
40px wells, 11px radius, strong hairline, enamel-deep fill (white in day). Focus turns the border accent with a 3px accent-soft halo. Switches are 40 by 23px; the range is a 6px line whose thumb is a station disc ringed in accent.

### Navigation
Left rail: 38px nav items with a count; active is raised tile with a hairline inset and accent icon; Health carries a solid red alert count. Below, the Tags legend lists each line with its dash and count, and a quick-access tile shows the hotkey in keycaps.

### Register (signature)
Logins grouped under line heading pills. Each 56px row has a track column (5px line, porcelain station ringed in ink), title and username, and a right-aligned day figure. Due-soon figures turn amber. Overdue rows sit first in their own section under a solid red "Overdue" pill, as separate boxes with a red row tint and red hairline, no track pieces. Don't-care rows drop to tertiary ink with a hollow station. Selected rows get the raised tile and an accent-line inset.

### Rotation journey map (signature)
A 20px-radius tile: hero figure and sentence, then a map. The rail is the line ink at 30% with the travelled part solid; stations for Changed (ringed), Motion heads-up (a double ring in the line's ink) and Due (hollow); labels hang below; Today sits above the train. Long histories compress with a two-part scale and a slanted double-stroke break mark. The train is porcelain on a healthy journey and amber when due soon. Overdue journeys turn the figure, train, Today label and Due ring red and continue past Due as a dashed red overrun. Don't-care logins show "Not tracked" instead of a map.

### Right rail tiles and Health board
Vault health ring (score tinted by tone), "Due next" arrivals with station dots and figures, and a Status tile listing each service with its pill. The Health view repeats the board at full width as 46px rows, then issue cards whose rows reuse the station track.

### Station avatar
A porcelain disc with a 4px ring in the login's line ink and a 900-weight initial (28, 34 and 58px sizes).

### Toasts, kbd, meter
Toasts float bottom-centre on the raised tile with float-medium and a status-coloured icon. Keycaps are 24px rounded tiles at 800 with a 2px under-edge. The strength meter is four 7px line segments lit in the status colour.

### Quick-access popup
Same tokens: search well 44px at 13px radius, detected-site chip in accent fill, 54px result rows with a pill-shaped Fill button in accent fill, section labels at 800, and a footer legend of keycaps.

## Do's and Don'ts

### Do:
- **Do** keep red (#ff6b73 / #d92631), amber (#f5a524) and green (#22c56f) for overdue, due soon and healthy only, in both themes.
- **Do** draw every tag as a line from `LINE_INKS`, and untagged logins on the no-line grey (#8590b4).
- **Do** set titles, pills, counts and figures in Hanken Grotesk 800 to 900, and body copy in Inter 13.5px.
- **Do** use the service words (Suspended, Delayed, Faulty, Crowded, Out of service, Good service) wherever status is shown as a board or pill.
- **Do** separate tiles with tone and 1px hairlines; reserve shadows for floating layers.
- **Do** let the accent drive only the primary action, focus, selection and active state, and pair each accent with its own `--on-accent`.
- **Do** keep the left rail midnight in the day theme.
- **Do** keep internal ids `valtr.theme`, `valtr.accent` and the accent key `indigo` (drawn as Cobalt) for saved-preference compatibility.
- **Do** keep the train's arrival (0.9s, `cubic-bezier(.16,1,.3,1)`) as the one authored motion moment, and honour reduced motion.

### Don't:
- **Don't** give a tag a red, amber or green line ink.
- **Don't** fill large surfaces with colour; colour belongs to lines, pills, stations and figures.
- **Don't** add uppercase tracked kickers or eyebrows above titles; captions are 800-weight sentence case.
- **Don't** load fonts or assets from a CDN; Hanken Grotesk and Inter ship in `web_ui/fonts`.
- **Don't** add a second decorative animation beside the train; other motion stays functional (fades, rises, press, toggle).
- **Don't** show real user data in mocks or screenshots; use invented sites and usernames.
