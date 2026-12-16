# HydroSizer: Drawings tab (indicative tank drawing for quotation)

Date: 2026-12-16
Tool: `tools-src/hydrosizer.html` (plaintext, git-ignored) → locked to `tools/hydrosizer.html`
Builds on: `docs/superpowers/specs/2026-11-08-hydrosizer-upgrade-design.md` (the tank tab and its conventions)

## Why

Harvey, in his words: "more often than not you want to get a quote but need some
form of drawing available." Today he draws one by hand for each tank. A third
HydroSizer tab, **Drawings**, takes a cylindrical tank and its connections and
produces an A3 sheet with plan, front and side views and a connection schedule,
good enough to send to a tank supplier with a request for a price. Success is
that he can go from a sized tank to a sendable PDF in a few minutes.

## Goals

1. A **Drawings** tab: tank internal diameter and height, plus a list of
   connections (DN, height up the shell, angle from 0°, projection), typed in
   from scratch.
2. A **"Pull info from tank sizing"** button that fills the tab from the tank
   the Tank sizing tab has just sized. Harvey: "in some cases you might want
   that, in some you might not." It is a one-off copy, not a live link.
3. An A3 landscape sheet: plan, front view, side view, connection schedule,
   notes, title block, shown on screen as it is built.
4. **Export as a sharp, vector PDF** (Harvey: "make the export sharp"). Lines
   and text are drawn into the PDF, not screenshotted.
5. When the tank came from Tank sizing: the internal levels and volumes (dead
   volume, submergence, working volume, ullage, freeboard) drawn as bands on
   the front view, with a volumes table.

## Non-goals

- **DXF or any CAD export.** Harvey: "just a pdf is fine."
- **Volumes for a tank typed in from scratch.** Harvey: "only add volumes if you
  pull it over from the tank sizing for now."
- Branding of any kind (no YTL, Wessex Water or site logo). Harvey: "dont put any brand".
- Roof connections, manways, hatches, ladders, supports, lifting lugs, wall
  thickness, insulation: covered by the free-text notes box, not drawn.
- Tangential or non-radial nozzles. All shell connections are radial.
- Flange tables, PCDs, bolt holes, pressure ratings as data. A per-connection
  notes field carries "PN16 flange" and the like as text.
- Rectangular tanks, roof/base shapes other than flat.
- More than one drawing sheet (the only exception is a schedule continuation
  page for a very long connection list); saving/loading drawing files.
- A live link between the tabs (editing Tank sizing does not change the drawing).

## Anti-goals

- **A fuzzy PDF.** No html2canvas for this tab's export.
- **A PDF that does not match the screen.** Screen and PDF are drawn from one
  description of the sheet (see Approaches).
- **Anything that could be taken for a construction drawing.** The stamp
  "INDICATIVE - FOR QUOTATION ONLY - NOT FOR CONSTRUCTION" is prominent on every export.
- **A wireframe or generic look** on the tab itself (carried over from the
  2026-11-08 spec: Harvey rejected rough mockups outright; anything shown to him
  is in real styling with real numbers).

## Approaches considered

- **A. Describe the sheet once, draw it twice (chosen by Harvey).** A new tested
  module computes every primitive on the A3 sheet in sheet millimetres: lines,
  circles, ellipses, dashed hidden lines, dimensions, text, table cells. The
  page renders that list to SVG on screen and to jsPDF vector calls for export.
  What is on screen is what prints, and the geometry is unit-tested.
- B. Draw SVG on screen and convert it with svg2pdf. Rejected: a new vendored
  library the site does not have, and converters handle text and dash patterns
  unreliably.
- C. Hand-write the screen drawing and the PDF drawing separately. Rejected: the
  two drift, and the PDF quietly stops matching.
- (A raster screenshot of the SVG was ruled out up front: not sharp.)

## Conventions

- **Angles:** 0° at the top of the plan on the sheet, measured **clockwise
  looking down** on the tank, 0 ≤ θ < 360 (inputs normalised, so 360 → 0, −90 → 270).
  The plan shows a datum arrow marked 0°.
- **Third-angle projection**, with the third-angle symbol in the title block:
  - **Plan**: looking down, roof omitted ("PLAN (ROOF OMITTED)") so base
    connections inside the shell are visible.
  - **Front view**: viewer stands at **180° looking towards 0°**. Placed directly
    below the plan, same scale, centres aligned. In this view a shell point at
    angle θ sits at horizontal offset `x = R·sin θ` from the tank centreline
    (90° to the right, 270° to the left). It is on the near (visible) half when
    `cos θ < 0`, on the far half (drawn dashed) when `cos θ > 0`, and on the
    silhouette when `cos θ = 0`.
  - **Side view**: viewer stands at **90° looking towards 270°**. Placed to the
    right of the front view, same scale, floors aligned. Horizontal offset
    `x = R·cos θ` (0° to the right, 180° to the left). Visible when `sin θ > 0`,
    dashed when `sin θ < 0`, silhouette when `sin θ = 0`.
- **Units:** inputs follow the rest of HydroSizer: tank diameter, tank height
  and connection heights in **m**; DN and projection in **mm**. The sheet is in
  **mm throughout**, with the note "ALL DIMENSIONS IN MILLIMETRES. HEIGHTS ARE
  ABOVE TANK FLOOR. DO NOT SCALE." (My call.)
- **Heights are to the connection centreline** above the internal floor, everywhere.
- **The shell is drawn as a single line at the internal diameter** and the notes
  say dimensions are internal. (My call: the supplier sets wall thickness.)
- DN is the internal bore, as in the rest of HydroSizer.

## The tab

Third tab button after "Tank sizing": **Drawings**, same segmented-tab idiom.
Layout follows the existing three-column pattern, collapsed to two: inputs on
the left, the sheet preview on the right (wide). Below 820 px it collapses to
one column like the other tabs.

### Inputs (cards, left column)

**Title block**
- Project name (text)
- Project number (text)
- Revision (text, default "P01")
- Drawn by (text)
- Date (date, default today)
- Drawing title (text, default "Tank general arrangement")
- The stamp is fixed, not editable.

**Tank**
- **Pull info from tank sizing** button (see "Pulling from Tank sizing").
- Internal diameter (m)
- Height (m): internal floor to top of shell.
- Roof and base: flat, drawn as straight lines. Not an input.

**Connections**: an editable list, one row per connection, with add and remove.
- Tag: automatic, N1, N2, … in list order; renumbered when rows are removed or
  reordered. (My call.)
- Service: free text (e.g. "Inlet", "Outlet", "Overflow", "Drain", "Vent").
- Location: **Shell** or **Base**.
- DN (mm): number field suggesting the standard DN list, accepting any bore
  (same as the tank tab's DN fields).
- Shell: height to centreline (m), angle (°), projection from the shell outside (mm, default 150).
- Base: angle (°), offset from tank centre (m, default 0), projection below the floor (mm, default 150).
- Notes: free text, printed in the schedule (e.g. "PN16 flange", "with puddle flange").

**Notes**: free text box, printed in the notes area of the sheet (e.g. "GRP,
insulated, access hatch on roof").

**Export PDF**: the existing header button exports the Drawings sheet when the
Drawings tab is active (the Pipe and Tank tabs keep their current screenshot
export unchanged).

### Checks (warning chips; nothing blocks export)

- **Outside the shell height:** a shell connection whose centreline ± DN/2 falls
  below 0 or above the tank height.
- **Outside the base:** a base connection whose offset + DN/2 exceeds the internal radius.
- **Clash:** two shell connections whose bores overlap on the developed shell:
  `√((R·Δθ)² + Δh²) < (DN₁ + DN₂)/2`, with Δθ the smaller angular gap in radians.
  Two base connections clash when their plan circles overlap.
- **Level above the top:** a pulled level that sits above the tank height
  (possible if the height was edited after pulling).
- Missing or invalid numbers highlight the field, as on the tank tab; the sheet
  draws whatever is valid.

### Persistence

Drawing inputs are saved in the browser (localStorage) and restored on reload,
as the tool already does for the liquid choice. (My call.)

## Pulling from Tank sizing

The button reads the current Tank sizing inputs and `calcTank` result. If the
tank tab has invalid inputs, the button does nothing and says "Fix the Tank
sizing inputs first."

| Drawings field | From Tank sizing |
|---|---|
| Internal diameter | tank diameter |
| Height | `top` (overall height) |
| Connection "Inlet", shell | DN = inlet DN; centreline = inlet invert + DN/2000 |
| Connection "Outlet", shell (horizontal outlet) | DN = outlet DN; centreline = outlet datum height |
| Connection "Outlet", base (vertical outlet) | DN = outlet DN; offset 0; projection default (the inlet-plane height above the floor is not drawn; bell mouths are not drawn) |
| Connection "Overflow", shell (only if the overflow is on) | DN = overflow DN; centreline = TWL + DN/2000 |
| Levels | floor 0, outlet datum, MWL, TWL, controlling level, top |

**Default angles** for pulled connections (Tank sizing has no angles): inlet 0°,
outlet 180°, overflow 90°. They are shown with a hint "angle not set yet: check
before export" until edited. (My call.)

**Pulling again** replaces the tank size, the levels and the rows that came from
a previous pull (Inlet, Outlet, Overflow, marked "from Tank sizing"), keeping
any angle, projection and notes the user set on those rows, and keeps every row
the user added by hand. If the overflow is now off, its pulled row is removed.
If the outlet has switched between horizontal and vertical, the Outlet row
switches between Shell and Base and keeps its angle, projection and notes.
(My call, so a re-pull after a re-size never loses hand-added drains and vents.)

## Internal levels and volumes (pulled tanks only)

Harvey named five bands. From the floor up:

| Band | From | To |
|---|---|---|
| Dead volume | floor | outlet datum |
| Submergence | outlet datum | MWL |
| Working volume | MWL | TWL |
| Ullage | TWL | controlling level (highest of TWL, overflow soffit, inlet soffit) |
| Freeboard | controlling level | top of tank |

(Harvey confirmed ullage runs from TWL to the controlling level and freeboard
from there to the top. Note the tank tab's own "dead volume" is floor to MWL;
on the drawing it is split into dead volume and submergence as Harvey listed.)

- On the **front view only**: each level boundary drawn as a thin chain line
  across the inside of the shell, labelled with its name and height in mm
  (e.g. "TWL +4850"); each band lightly tinted and labelled with its name.
  A band of zero depth (e.g. ullage when TWL controls) is omitted.
- A **Volumes table** next to the schedule: band, from (mm), to (mm), depth
  (mm), volume (m³, 1 dp), computed from the levels and the **current** diameter.
- A **Show volumes** toggle (Harvey, 2026-12-16: "toggle for volumes if you want
  it included or not"), on by default and shown only when levels exist. Off
  hides the water fills, level column, inside depth dimensions and the volumes
  table, leaving shell and connections; the levels are kept, so turning it back
  on restores them. (Replaces the earlier "Remove levels" link.)
- A tank typed in from scratch shows no levels, bands or volumes table.

## The sheet (A3 landscape, 420 × 297 mm)

**Look (approved by Harvey 2026-12-16 from a mock-up, after rejecting the first
plain render as "unbelievably ugly"):** the drawing follows the Tank sizing
tab's elevation. The reference is
`docs/superpowers/specs/2026-12-16-hydrosizer-drawings-mockup.svg`. Build to it.
It shows:
- racing-green water fills (darker below MWL, lighter for working volume) with
  a green TWL line;
- hatched freeboard, ground hatching under the floor;
- heavy walls, and pipe stubs as white boxes with a dark outline;
- a level column on the right of the front view with markers and bold heights;
- depth dimensions inside the tank on the left;
- connection tags as small green pills;
- quiet tables with stone-grey rules;
- section headings with a green dot;
- a solid green stamp band in the title block.

Colours are the site's light-mode tokens, fixed (the sheet is paper and stays
white in dark mode too). The PDF is in colour. Where this section's earlier
wording (tag bubbles, band names inside the shell, level labels on the left)
differs from the mock-up, the mock-up wins.

Paper-white in both light and dark mode. Border with a
10 mm margin. Zones:

```
┌─────────────────────────────────────────────────────────────┬──────────────────┐
│  PLAN (ROOF OMITTED)                                         │ CONNECTION       │
│     0° datum arrow, angle ticks, connections with tags       │ SCHEDULE         │
│                                                              │                  │
├──────────────────────────────────┬──────────────────────────┤ VOLUMES (pulled) │
│  FRONT VIEW (FROM 180°)          │  SIDE VIEW (FROM 90°)    │                  │
│  levels & bands (pulled only)    │                          │ NOTES            │
│  overall height, diameter dims   │                          ├──────────────────┤
│                                  │                          │ TITLE BLOCK      │
└──────────────────────────────────┴──────────────────────────┴──────────────────┘
```

- **Scale choice** (Harvey, 2026-12-16: "give optionality for scale"): a Scale
  dropdown with **Auto** (the default, the rule below) and each standard scale.
  Scales at which the views would not fit the sheet are shown but disabled
  ("too big for the sheet"). If a scale chosen earlier no longer fits after an
  edit, the sheet falls back to Auto and a chip says so.
- **Auto scale:** one scale for all three views, the largest of 1:10, 1:20, 1:25,
  1:50, 1:100, 1:200 at which the plan stacked above the front view, and the
  side view beside the front view, fit their zones with room for dimensions and
  tags. Printed in the title block as "SCALE 1:50 @ A3". If even 1:200 does
  not fit, use the exact scale that does, rounded down to a whole number
  (e.g. 1:263), and show a "non-standard scale" chip. (My call.)
- **Plan:** shell circle; each shell connection as a radial stub of width DN
  and length = projection, with a flange line at its face; each base connection
  as a dashed circle of diameter DN at its offset and angle; tag bubbles with
  leaders; 0°, 90°, 180°, 270° ticks with the datum arrow at 0°; each connection's
  angle labelled.
- **Front and side views:** shell rectangle (internal diameter × height),
  flat roof and base lines. Each shell connection drawn as the true projection
  of a radial stub: from the shell to the flange face along its projected
  direction, with the face shown as an ellipse whose horizontal half-width is
  (DN/2)·|cos| of the angle between the stub and the viewing direction.
  Connections on the far half dashed. Base connections drawn below the floor as
  a stub of length = projection. Tags on every connection.
- **Dimensions:** overall height and internal diameter on the front view; the
  centreline height of each shell connection, either as dimension lines or as
  height labels (builder's call, as long as they stay legible with eight or more
  connections).
- **Connection schedule:** columns Tag, Service, DN, Location, Height to ℄ (mm)
  or Offset (mm) for base, Angle (°), Projection (mm), Notes. The schedule
  must fit at least 12 connections. Beyond what fits, the text size steps down
  to a legible minimum, and past that the tab shows a "too many connections
  for one sheet" chip and the export lists the overflow rows on a second A3
  page with the same title block. (My call.)
- **Notes area:** the fixed note on units/scale, then the user's notes.
- **Title block:** project name, project number, drawing title, revision, drawn
  by, date, scale, third-angle projection symbol, and the stamp
  **INDICATIVE - FOR QUOTATION ONLY - NOT FOR CONSTRUCTION** in bold capitals.
  No logo or brand.

## Export

- Built with the vendored jsPDF (`assets/vendor/jspdf.umd.min.js`), A3
  landscape, by walking the same primitive list the screen uses: lines,
  polylines, circles, ellipses, rectangles (filled for band tints), dash
  patterns, text with alignment.
- **Text encoding:** jsPDF's built-in fonts do not cover every character (the
  existing export strips its header to ASCII). The builder must check whether
  °, ³ and ℄ print; any that do not get a fallback ("deg", "m3", "CL"), and
  user text is filtered the same way. The stamp uses a plain hyphen.
- File name: `<project number>_<drawing title>_<revision>.pdf`, unsafe
  characters replaced; "HydroSizer_Drawing_<date>.pdf" when the fields are blank.

## Code shape

- New module **`assets/js/tank-drawing-core.js`**, pure, no DOM, node-testable,
  following the `hydro-core.js` pattern. Nothing in it is licensed data, so it
  may be public. It covers:
  - angle normalisation, and the plan/front/side projection of a connection
    (position, visible or hidden);
  - checks (outside height, outside base, clashes, levels above top);
  - the pull mapping from tank inputs + `calcTank` result to a drawing model,
    including the merge on re-pull;
  - the level bands and their volumes;
  - scale selection;
  - `buildSheet(model)` → a list of primitives in sheet mm
    (`{type:'line'|'polyline'|'circle'|'ellipse'|'rect'|'text', …, dash, weight, fill}`).
- In `tools-src/hydrosizer.html`: the tab, the input cards, a primitives → SVG
  renderer for the preview, a primitives → jsPDF renderer for export.
- Tests in **`tests/tank-drawing-core.test.js`**, run by `npm test`.

## Tests the core must cover

- Angle normalisation (360, negative, > 360).
- Projection: 0°, 90°, 180°, 270° and an oblique angle in each view: horizontal
  offset and visible/hidden/silhouette as defined above.
- Checks: a connection poking above the top and below the floor; a base
  connection outside the base; two clashing shell connections, including across
  the 0°/360° seam; two that just clear.
- Pull mapping: horizontal and vertical outlet; overflow on and off; inlet
  centreline = invert + DN/2; overflow centreline = TWL + DN/2.
- Re-pull keeps hand-added rows and the user's angles on pulled rows; removes
  the overflow row when the overflow is now off.
- Bands: the five bands and volumes for a pulled tank; a zero-depth ullage
  omitted; volumes follow a changed diameter.
- Scale: picks the largest standard scale that fits; a very tall and a very wide tank.
- `buildSheet`: the stamp and title block fields are present; one schedule row
  per connection; hidden connections carry a dash pattern; no primitive falls
  outside the A3 border.

## Constraints

- **Source of truth is `tools-src/hydrosizer.html`**, git-ignored and per
  worktree. Every copy found on 2026-12-16 is the same size (98,686 bytes) and
  dates from the 2026-11-08 upgrade or later copies of it. Before editing,
  confirm the copy is identical to what is locked on `origin/main` (memory
  "Re-lock trap"). Work on `D:\ClaudeCode` (memory "Work on D: drive"); the local
  `main` there is 46 commits behind `origin/main`, so branch from `origin/main`.
- **Harvey runs `node scripts/lock-tools.mjs` himself.** Claude never handles
  the workshop code. When the feature ships, add a string from it to
  `scripts/tool-must-have.json` under `hydrosizer.html` so an old copy can't
  undo it.
- Static site, no build step, no new libraries. jsPDF is already vendored.
- Regenerate `assets/img/previews/hydrosizer.webp` after the UI change.
- Site styling (`site.css` tokens, Geist, existing card/chip/segmented idioms),
  light and dark modes. Use the `frontend-design` skill for the visual pass.
- **Sign-off checkpoint:** before polishing, show Harvey an exported A3 PDF
  (rendered to an image) of a real tank with five or six connections and pulled
  levels. He prefers to judge a look from a real picture.

## Left to the builder

- Exact sheet zone sizes, line weights, text sizes, tag bubble style, band tint.
- Whether connection heights are dimension lines or height labels (legibility first).
- The connection list's exact controls (inline table vs one card per row).
- How the preview fits the screen (zoom to fit, scroll).
