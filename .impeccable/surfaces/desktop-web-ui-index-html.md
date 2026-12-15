---
version: 1
slug: "desktop-web-ui-index-html"
primary_target: "desktop/web_ui/index.html"
related_targets: ["desktop/web_ui/popup.html"]
---

# Cipher main window + quick-access popup

Mode: Operate. Audience and jobs: see PRODUCT.md (fill fast via hotkey; keep the vault in order).
Scope: full replacement of the visual world for desktop/web_ui (index.html, popup.html, base.css, styles.css, popup_styles.css, render code in app.js/popup.js). Behaviour, copy facts, API calls and keyboard flows stay.

## Direction contract

- **THESIS:** Your vault is a night metro network: every password rides a coloured line from "changed" to "due", and Cipher tells you which ones arrive next. It refuses the category's grey list with a blue accent.
- **OWN-WORLD:** Midnight-blue enamel ground (#0B1638 night; a pale porcelain day theme with the same roles), porcelain-white ink, four line inks used only for tags: cobalt, scarlet, amber, green. Red is overdue and danger, amber is due soon or weak, green is healthy. Chunky Hanken Grotesk for headings, figures, pills; Inter for reading. Rounded 12-18px tiles on 1px hairlines, colour lives in lines, pills and figures.
- **STORY:** Open Cipher, see what is overdue (a loud red "Suspended" section), what arrives in the next 15 days, and every other login on its tag's line; open one to see its rotation journey and copy its credentials; Health reads as service status.
- **FIRST VIEWPORT:** Left rail (brand interchange mark, nav with counts, Lines legend = tags, quick-access tile). Register column: page title, search, overdue section, logins grouped by line with station ticks and a right-aligned days figure. Detail: site, actions, the rotation journey map with the train at today, credential fields, strength. Right rail tiles: vault health ring, next arrivals, service status.
- **FORM:** Night metro (challenger wayfinding-cartography-signage-midnight-transit-diagram, bolder re-roll round 1, dealt 5th); seed:401540a2f6fd32f7.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

## Constraints
Fully offline (fonts bundled via @fontsource, no CDN); keyboard-first popup unchanged; light/dark/system themes and the user's accent picker stay (accent drives the primary action and focus); "don't care" logins are "out of service"; demo data only in mocks.
