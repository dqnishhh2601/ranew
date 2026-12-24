# Design skill notes

Three public design skills were **read and applied by hand. None was installed.** No installer, CLI,
detector, hook or script from any of these repositories was run, nothing was copied into the project,
and no project configuration was changed. The guidance below is distilled in our own words.

Date read: 2026-12-24. Tags used below: **[I]** impeccable, **[F]** frontend-design, **[W]** web-design-guidelines.

## Sources

| | impeccable | frontend-design | web-design-guidelines |
|---|---|---|---|
| Repository | `pbakaus/impeccable` | `anthropics/skills` (`skills/frontend-design`) | `vercel-labs/agent-skills` (`skills/web-design-guidelines`) |
| Skill name (frontmatter) | `impeccable` (v4.13.20), sub-commands such as `critique`, `audit`, `distill`, `clarify`, `polish`, `typeset`, `colorize`, `layout`, `animate`, `harden`, `adapt` | `frontend-design` | `web-design-guidelines` (v1.1.0, author vercel) |
| Licence | Apache-2.0 (root `LICENSE`; `NOTICE.md` lists MIT, OFL and MPL parts we did not use) | Apache-2.0 (`skills/frontend-design/LICENSE.txt`) | MIT as stated in the repository README; the skill file itself carries no licence field |
| Pinned commit (default branch head when read) | `a6ee310ec2cd7dd51334d47a111dd25fc38ecdef` | `719bc4d770751e89b8937629f83a2f87bcdef070` | `18e8440f8e9eebe072fe1617bf19af957e942a97` |
| Files read at that commit | `README.md`, `NOTICE.md`, `.claude/skills/impeccable/SKILL.md`, and in `reference/`: `critique.md`, `critique-rubric.md`, `craft-floor.md`, `distill.md`, `clarify.md`, `audit.md`, `polish.md`, `typeset.md`, `colorize.md`, `layout.md`, `animate.md`, `harden.md`, `adapt.md`, `mode-operate.md` | `README.md` (repo root), `SKILL.md`, `LICENSE.txt` (the skill has no other files) | `README.md` (repo root), `SKILL.md`, `references/command.md` (the only reference file) |

`web-design-guidelines` bundles a snapshot of `vercel-labs/web-interface-guidelines` `command.md`, which the
skill pins to upstream commit `434b7f91364665f2f733b310ec54809bf8f37937`.

## What could not be accessed, and other limits

- Files were read through a fetch tool that returns a converted, summarised rendering rather than raw
  bytes. Rules and numbers were captured file by file, but exact wording was not, and a rule could have
  been dropped in conversion. Re-read the pinned files before treating any item here as a quotation.
- impeccable: the full repository tree listing was too large to read in one pass, so only the
  `.claude/skills/impeccable/` build was enumerated. About 35 other reference files (for example
  `bolder`, `quieter`, `delight`, `onboard`, `optimize`, `shape`, `new-work*`, `ios`, `android`, `live*`)
  were not read. The bundled detector (the README says 63 rules) was neither run nor was its rule list
  read, so "detector" findings do not exist for this project. impeccable's critique method expects two
  isolated assessments plus the detector; ours is the design-review half only and must be labelled so.
- anthropics/skills and vercel-labs/agent-skills: the GitHub licence endpoint returned 404 for both
  repositories (no root licence file detected). Licences above come from the skill's own `LICENSE.txt`
  and from the README respectively. The anthropics README adds that skills are demonstration material.
- The vercel README describes 11 categories and "100+ rules"; the bundled file read here has 17 short
  sections. We applied the file, not the README description.

## Where the skills disagree, and what we do

| Topic | Disagreement | Decision for Ranew |
|---|---|---|
| Palette | [F] names cream plus terracotta as an overused default look, but says a look the brief pins must be followed. [I] says the same about pinned briefs. | Keep the pinned palette. Earn distinctiveness from the map, real cat portraits and the heading face, not from more colour. |
| Letter case | [W] wants Title Case headings and buttons. [F] wants sentence case and plain language. | Sentence case everywhere; it matches the brief's neighbourhood voice and the current app. |
| Touch target | [I] says 44 px (and cites 24 px as the WCAG 2.2 AA floor). The project brief says 48 px. | 48 px for every control; 24 px floor only for inline text links. |
| Labels above content | [I] bans kickers/eyebrows; [F] lists all-caps labels as a tell. [W] is silent. | No eyebrow lines. The neighbourhood name becomes the header itself. |
| Motion properties | [W] says animate only transform and opacity. [I] allows blur, clip and mask when they stay smooth. | Transform and opacity only; the map already costs enough on a phone. |

## Checklists

### 1. Critique method [I]
- [ ] Fix one concrete target per critique (a route or a screenshot at 390 x 844), and look before reading code.
- [ ] Judge specificity first: could an unrelated product ship this screen unchanged? Decide before any tooling.
- [ ] Score Nielsen's ten heuristics 0 to 4 each; 4 means excellent, not acceptable. Bands of 40: 36+ polish
      only, 28 to 35 good, 20 to 27 significant work, 12 to 19 overhaul, under 12 redesign.
- [ ] Run the eight-point cognitive-load check: single focus, groups of four or fewer, visible grouping, one
      obvious most-important element, one decision at a time, at most four options per decision point, no
      remembering across screens, complexity revealed only when needed. Two or three failures is moderate,
      four or more is critical.
- [ ] Walk the primary action as personas. For this app: the one-handed distracted mobile user (actions in the
      bottom half, state survives interruption, little typing), the first-timer (first action obvious within
      5 seconds, every icon labelled, success confirmed), the keyboard and screen-reader user, and the
      stress tester (empty, very long, refresh mid-flow).
- [ ] Write every defect as its own finding with severity (P0 blocks the task, P1 major or an AA failure, P2 minor
      with workaround, P3 polish), the exact element, the user impact and a concrete fix. Name 2 or 3 things that work.
- [ ] Say what evidence produced each finding (screenshot, source, emulated viewport, real device) and what was not tested.
- [ ] Re-critique after fixes and compare scores; never mark an overlay or check as seen if it did not run.

### 2. Hierarchy and copy simplification [I][F][W]
- [ ] Name the one job of the screen. One primary action, one or two secondary, the rest behind "More".
- [ ] State each fact once. Delete intros that repeat the heading and summaries that repeat the list below.
- [ ] Remove borders, shadows, backgrounds and labels that do not carry hierarchy, state or meaning.
- [ ] Group by proximity before reaching for a container. Never nest a card in a card.
- [ ] Hide rare detail behind a clear entry point; do not remove information people need to decide.
- [ ] Buttons say verb plus object and describe the result ("Save sighting"), never a bare "Continue" or "OK".
- [ ] Use one noun and one verb per concept across the product; keep a short glossary when terms drift.
- [ ] Write from the neighbour's side in plain words. No system or implementation vocabulary.
- [ ] Errors: what failed, why if known, how to recover. No blame, no internal codes, no invented causes.
- [ ] Empty states distinguish first use, no results and failure, and offer the next step.
- [ ] Success is brief and confirms the outcome. Loading text names the real operation and ends with an ellipsis character.
- [ ] Serious moments (reports, privacy, deletion) get calm, plain treatment. No jokes, no reward styling.
- [ ] Numerals for counts; active voice; second person.

### 3. Typography [I][F][W]
- [ ] One family, or two that are plainly different with a role only each can do. Choose the face on purpose.
- [ ] App screens use fixed role sizes, not fluid display type. Roles are recognisable without reading the words.
- [ ] Body and inputs at 16 px minimum; 14 px only for truly secondary lines. Never block zoom or text scaling.
- [ ] Prose measure 45 to 75 characters; wider lines need more leading. Letter-spacing never tighter than -0.04em.
- [ ] Headings get more space above than below; balance heading wraps, use pretty wrapping for body.
- [ ] Tabular numerals for times, counts and anything compared in a column.
- [ ] Real ellipsis and curly quotes; non-breaking space between a number and its unit.
- [ ] Load only the weights used, preload the heading font, swap on load, and match fallback metrics so text does not jump.
- [ ] Test real copy, long names and 200% text at every supported width.

### 4. Colour [I][F][W]
- [ ] Give every colour a role (canvas, text, action, selection, border, attention, map). No role, no colour.
- [ ] In an app, colour signals action, selection and status. An accent keeps its force by being rare.
- [ ] The primary action is the only thing in its colour; do not spend that colour on decoration.
- [ ] Measure computed pairs: body text and placeholders 4.5:1, large text 3:1, control boundaries, icons and focus rings 3:1.
- [ ] Check hover, pressed, disabled, selected, text over images and over the map, not just the rest state.
- [ ] Secondary text on a tinted surface is derived from the text colour or the surface hue, never a generic grey.
- [ ] Anything shown by colour also has text, an icon, a shape or a position.
- [ ] Prefer solid colours to stacked translucent layers; alpha makes contrast depend on what is underneath.
- [ ] Theme the browser's own surfaces: selection, caret, focus ring, `theme-color`, and give native selects explicit colours.

### 5. Spacing and layout [I][W]
- [ ] One documented scale on a 4 px base. No one-off values.
- [ ] Tight inside a group, generous between groups; rhythm comes from that contrast.
- [ ] Squint test: the most important thing is still the most visible.
- [ ] Single column on phones; controls used most sit within thumb reach in the lower half.
- [ ] Depth only where it explains state or stacking (floating controls, the sheet).
- [ ] Flex children that hold text get `min-width: 0`; long text truncates, clamps or wraps on purpose.
- [ ] No horizontal scroll at 320 px; fix the overflowing element rather than hiding overflow.
- [ ] Visual order, focus order and reading order match.
- [ ] Use `gap` for sibling spacing and layout CSS instead of measuring in script.

### 6. Motion [I][F][W]
- [ ] Animate only to acknowledge an action, explain a state or place change, or keep continuity. Otherwise do not.
- [ ] Durations: 100 to 150 ms feedback, 150 to 300 ms state change, 300 to 500 ms sheet or view change. Exits faster than entrances.
- [ ] Decelerating ease such as `cubic-bezier(0.16, 1, 0.3, 1)`; no bounce or elastic by default.
- [ ] No entrance animation repeated on every card or section; no page-load choreography people must wait through.
- [ ] List properties in transitions (never `all`); animate transform and opacity; set the right transform origin.
- [ ] Animations can be interrupted by the next tap.
- [ ] Reduced motion keeps feedback but removes travel: fewer and gentler, not a blanket zero-duration override.
- [ ] Hover effects never move the pointer target or its neighbours, and nothing depends on hover.

### 7. Forms [W][I]
- [ ] Every control has a visible, persistent, clickable label. Placeholders are examples only.
- [ ] Correct `type`, `inputmode`, `autocomplete` and a meaningful `name`; spellcheck off for emails and codes.
- [ ] Never block paste. Do not autofocus on mobile.
- [ ] Keep the submit button enabled until the request starts; then show progress and prevent a second submit.
- [ ] Errors appear beside the field, say how to fix it, are announced politely, and focus moves to the first one.
- [ ] Keep what the person typed after any failure; warn before leaving with unsaved input.
- [ ] Checkbox or radio and its label are one hit area with no dead gap.
- [ ] Prefer a choice over typing; offer safe defaults and show them.
- [ ] State format and privacy consequences before submission, not after.
- [ ] Destructive actions name the object and consequence, and offer undo or a named confirmation.

### 8. Focus and keyboard [W][I]
- [ ] Every interactive element has a visible `:focus-visible` style; never remove an outline without a replacement.
- [ ] Focus ring contrast at least 3:1 against whatever is behind it, including photos and map tiles.
- [ ] Sticky bars, the tab bar and sheets never cover the focused element.
- [ ] Buttons for actions, links for navigation. No clickable `div` or `span`.
- [ ] Icon-only controls have an accessible name; decorative icons are hidden from assistive tech.
- [ ] Dialogs and sheets move focus in, keep it there, close on Escape and return focus to the opener.
- [ ] Status changes (saved, failed, loading) are announced through a polite live region.
- [ ] Heading levels are in order, there is a skip link, and landmarks are present.

### 9. Navigation and state [W][I]
- [ ] Five or fewer top-level destinations, each with an icon and a visible label, with an unmistakable active state.
- [ ] Filters, tabs, the selected item and an open panel live in the URL so Back, reload and sharing work.
- [ ] Back closes an overlay before it leaves the page.
- [ ] Real links for navigation so open-in-new-tab works.
- [ ] No extra screen between intent and result; a menu page that only lists other pages is a wasted step.
- [ ] Keep where-am-I visible; keep context on screen so nothing must be remembered from the previous step.

### 10. Media [W][I]
- [ ] Images declare width and height (or a fixed aspect box) so nothing shifts.
- [ ] Lazy-load below the fold; give the first visible image fetch priority.
- [ ] Serve sized variants with `srcset` and `sizes`; use art-directed crops when a face would be lost.
- [ ] Alt text says what the image tells you; decorative images get empty alt.
- [ ] Do not approximate a cut-out with a crude geometric mask when the subject needs a real crop.
- [ ] Provide a designed fallback for a missing or failed image.

### 11. Performance [W][I]
- [ ] Virtualise or paginate lists over about 50 items.
- [ ] Do not read layout during render; batch reads and writes.
- [ ] Preconnect to asset origins; preload the critical font.
- [ ] Keep blur, filter and shadow effects to small bounded regions; no blanket `will-change`.
- [ ] Debounce search input (about 300 ms) and throttle scroll or map-move handlers (about 100 ms).
- [ ] Clean up listeners, timers and pending requests on unmount.
- [ ] Check layout shift, tap latency, image loading and a clean console on a throttled phone profile.

### 12. Touch, sheets and safe areas (matters for the map) [W][I]
- [ ] `touch-action: manipulation` on controls; set the tap highlight colour deliberately.
- [ ] `overscroll-behavior: contain` inside the sheet so it does not scroll the page behind it.
- [ ] Every drag, swipe or pinch has a tap and keyboard equivalent (labelled expand, collapse, zoom, next).
- [ ] A drag that is cancelled, leaves the control or loses capture clears its state; a second finger cannot hijack it.
- [ ] Swiping along the page's scroll axis scrolls the page, not the control under the thumb.
- [ ] Full-bleed surfaces pad with `env(safe-area-inset-*)`; viewport uses `viewport-fit=cover`; never disable zoom.
- [ ] Choose target sizes by pointer type, not screen width; test at 320 px, landscape and on a real touch device.

### 13. Anti-patterns to avoid [I][F][W]
- [ ] Card inside card; grids of identical icon-heading-text cards as page structure.
- [ ] Big-number statistic tiles with small labels; sparklines or rings standing in for content.
- [ ] Eyebrow or kicker lines above headings; all-caps labels; section numbers that carry no order.
- [ ] Gradient text; glass or blur used as decoration; soft gradient washes behind everything.
- [ ] A coloured bar down one side of a rounded box; hard offset shadows; zero-offset coloured glows.
- [ ] Emoji or Unicode glyphs (arrows, dots, sparkles) used as icons or bullets.
- [ ] Monospace as a costume; a system face used as the display voice.
- [ ] The same fade-and-rise on every block; hover lift on every card.
- [ ] Modals for tasks that need neither interruption nor trapped focus.
- [ ] One accented word in a headline; em-dash labels; middle-dot metadata strings; arrows appended to links.
- [ ] Zoom disabled; paste blocked; `transition: all`; outline removed with no replacement.
- [ ] Click handlers on non-interactive elements; navigation done in script instead of links.
- [ ] Inputs without labels; icon buttons without names; images without dimensions.
- [ ] Gesture-only actions; hover-only information; colour-only meaning.
- [ ] Hard-coded date and number formats where `Intl` formatting should be used.
- [ ] Mystery minimalism: removing labels or information people need in order to look clean.
