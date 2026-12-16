# HydroSizer Drawings tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A third HydroSizer tab, Drawings, that turns a cylindrical tank and its connections into an indicative A3 drawing (plan, front view, side view, connection schedule, title block), previewed on screen and exported as a sharp vector PDF.

**Architecture:** A new pure module `assets/js/tank-drawing-core.js` holds the drawing model, the checks, the pull from Tank sizing, and `buildSheet(model)`, which returns every primitive on the sheet in sheet millimetres. The page `tools-src/hydrosizer.html` renders those primitives twice: to SVG for the preview and to jsPDF calls for the export. What you see is what prints.

**Tech Stack:** Vanilla ES modules, no build step; `node --test` (`npm test`); vendored jsPDF (`/assets/vendor/jspdf.umd.min.js`, already loaded by the page); vendored pdf.js for verification only.

**Spec:** `docs/superpowers/specs/2026-12-16-hydrosizer-drawings-design.md`. Read it first. This plan argues from it and does not repeat its reasons.

## Global Constraints

- Static site, no build step, **no new libraries**.
- Work in `D:\ClaudeCode` (never the OneDrive copy). The local `main` there is 46 commits behind `origin/main`: branch from `origin/main`.
- `tools-src/hydrosizer.html` is git-ignored and per worktree. Every copy found on 2026-12-16 has SHA-256 starting `15D6F5F7AA28`. Start from that copy and check the hash first.
- **Never run `scripts/lock-tools.mjs` or handle the workshop code.** Harvey locks.
- All levels in the model are **m above the internal floor**; DN and projection in **mm**; the sheet is in **mm, origin top-left, y downward** (the same for SVG and jsPDF).
- Angles: **0° at the top of the plan, clockwise looking down**, normalised to 0 ≤ θ < 360.
- Front view from **180° looking towards 0°**: `x = R·sinθ`, near when `cosθ < 0`. Side view from **90° looking towards 270°**: `x = R·cosθ`, near when `sinθ > 0`. Third-angle layout: plan above front, side to the right of front.
- Stamp text, exactly: `INDICATIVE - FOR QUOTATION ONLY - NOT FOR CONSTRUCTION`.
- Fixed note, exactly: `ALL DIMENSIONS IN MILLIMETRES. HEIGHTS ARE ABOVE TANK FLOOR. DO NOT SCALE. DIMENSIONS ARE INTERNAL.`
- **No brand, logo or company name** anywhere on the sheet.
- Standard scales: 1:10, 1:20, 1:25, 1:50, 1:100, 1:200.
- Default projection 150 mm; default revision `P01`; default drawing title `Tank general arrangement`.
- Pulled default angles: inlet 0°, outlet 180°, overflow 90°.
- Band names, exactly: `Dead volume`, `Submergence`, `Working volume`, `Ullage`, `Freeboard`.
- The sheet stays paper-white in dark mode too, drawn in the fixed light-mode palette of the approved mock-up (`docs/superpowers/specs/2026-12-16-hydrosizer-drawings-mockup.svg`).
- The Pipe and Tank tabs' existing Export PDF behaviour is unchanged.

## Review Focus

1. **Fields half-typed or blank** (diameter `''`, a connection with no DN): the sheet still builds, invalid rows are left off it, and no primitive carries NaN. Test in Task 4.
2. **Long free text** (a 500-character note, an 80-character project name, a 40-character service): wrapped or clipped inside its box, never past the border. Test in Task 4.
3. **No connections yet:** the sheet builds and the schedule says `No connections`. Test in Task 4.
4. **Stored drawing from an older version, or corrupt** (`'{bad'`, no `connections` array, a connection missing fields): the defaults load without throwing. Test in Task 2.
5. **A pulled tank edited afterwards** (diameter shrunk until connections clash, height cut below the controlling level): the checks fire, zero- or negative-depth bands are left off, and no volume is negative. Test in Task 3.

---

## Data shapes (defined in Task 2, used everywhere)

```js
// DrawingModel
{ title: { projectName, projectNumber, revision, drawnBy, date /* 'YYYY-MM-DD' */, drawingTitle },
  tank: { diameter /* m */, height /* m */ },
  connections: Connection[],
  levels: Levels | null,          // only set by a pull
  notes: string }

// Connection
{ id /* string, stable */, service, location /* 'shell'|'base' */, dn /* mm */,
  height /* m, shell */, offset /* m, base */, angle /* deg */, projection /* mm */,
  notes, pulled /* null|'inlet'|'outlet'|'overflow' */, angleSet /* boolean */ }

// Levels (m above floor)
{ datum, datumLabel /* 'Outlet CL'|'Outlet inlet plane' */, mwl, twl, controlling }

// Primitive (sheet mm). lw = line weight mm; dash = mm array or null; fill = '#rrggbb' or null
{ type:'line', x1, y1, x2, y2, lw, dash }
{ type:'polyline', pts:[[x,y],…], closed, lw, dash, fill }
{ type:'circle', cx, cy, r, lw, dash, fill }
{ type:'ellipse', cx, cy, rx, ry, lw, dash }
{ type:'rect', x, y, w, h, lw, dash, fill }
{ type:'text', x, y, text, size /* pt */, align /* 'left'|'center'|'right' */, bold }
```

---

### Task 1: Worktree, and the geometry helpers

**Files:**
- Create: `assets/js/tank-drawing-core.js`
- Create: `tests/tank-drawing-core.test.js`
- Copy in: `docs/superpowers/specs/2026-12-16-hydrosizer-drawings-design.md` and this plan (both currently untracked in `D:\ClaudeCode\harveydeason-site`)

**Interfaces:**
- Produces: `A3 = {w:420, h:297, margin:10}`, `STANDARD_SCALES = [10,20,25,50,100,200]`, `STAMP`, `FIXED_NOTE`, `DEFAULT_PROJECTION_MM = 150`, `PULL_DEFAULT_ANGLES = {inlet:0, outlet:180, overflow:90}`; `normaliseAngle(deg) → number`; `planPoint(r, deg) → {x, y}` (model metres, y = north/up); `projectShell(view /* 'front'|'side' */, r, deg) → {x, side /* 'near'|'far'|'edge' */}`; `faceHalfWidth(view, dnMm, deg) → mm`; `tagFor(index) → 'N1'…`; `sheetText(s) → string`.

- [ ] **Step 1: Set up the worktree.** `git -C D:\ClaudeCode\harveydeason-site fetch`, then `git -C D:\ClaudeCode\harveydeason-site worktree add -b hydrosizer-drawings D:\ClaudeCode\harveydeason-site-drawings origin/main`. Copy `tools-src\hydrosizer.html` from `D:\ClaudeCode\harveydeason-site\tools-src\` into the new worktree's `tools-src\`, and copy every other `tools-src\*.html` too (the dev server needs them; they are not edited). Check `(Get-FileHash tools-src\hydrosizer.html).Hash` starts `15D6F5F7AA28`. Copy in the spec and the plan. Run `npm test`. Expected: all existing tests pass.

- [ ] **Step 2: Write the failing tests** in `tests/tank-drawing-core.test.js`, using the `approx` helper pattern from `tests/hydro-core.test.js`:
  - `normaliseAngle`: `360→0`, `-90→270`, `725→5`, `0→0`, `NaN→0`.
  - `planPoint(2, 0)` ≈ `{x:0, y:2}`; `planPoint(2, 90)` ≈ `{x:2, y:0}`; `planPoint(2, 180)` ≈ `{x:0, y:-2}`.
  - `projectShell('front', 1, θ)`: θ=180 → `{x≈0, side:'near'}`; θ=0 → `{x≈0, side:'far'}`; θ=90 → `{x≈1, side:'edge'}`; θ=270 → `{x≈-1, side:'edge'}`; θ=135 → `{x≈0.7071, side:'near'}`.
  - `projectShell('side', 1, θ)`: θ=90 → near, x≈0; θ=270 → far; θ=0 → `{x≈1, side:'edge'}`; θ=180 → `{x≈-1, side:'edge'}`; θ=45 → `{x≈0.7071, side:'near'}`.
  - `faceHalfWidth('front', 200, 180)` ≈ 100; `('front', 200, 90)` ≈ 0; `('side', 200, 90)` ≈ 100; `('side', 200, 0)` ≈ 0.
  - `tagFor(0) === 'N1'`, `tagFor(11) === 'N12'`.
  - `sheetText('A – B — C ‘q’ “d” ℄ ✓')` === `"A - B - C 'q' \"d\" CL "` (the unmapped non-Latin-1 character is dropped); `sheetText('25°, 3 m³')` keeps `°` and `³`; `sheetText(null) === ''`.
  - `STAMP` and `FIXED_NOTE` equal the Global Constraints text.

- [ ] **Step 3: Run** `node --test tests/tank-drawing-core.test.js`. Expected: FAIL, module not found.

- [ ] **Step 4: Implement the Task 1 exports.** "Edge" means `|cos θ|` (front) or `|sin θ|` (side) ≤ 1e-9. `sheetText` maps `– —` → `-`, `‘ ’` → `'`, `“ ”` → `"`, `℄` → `CL`, then drops any character above U+00FF. Put the file's header comment in the style of `hydro-core.js`: pure, no DOM, and the spec path.

- [ ] **Step 5: Run** `npm test`. Expected: PASS, including the existing suites.

- [ ] **Step 6: Commit** the module, the test, the spec and the plan: `feat(hydrosizer): drawing geometry helpers`.

### Task 2: Model, persistence, validation and checks

**Files:** Modify `assets/js/tank-drawing-core.js`, `tests/tank-drawing-core.test.js`

**Interfaces:**
- Consumes: Task 1 helpers.
- Produces: `defaultModel(todayIso) → DrawingModel` (diameter 3, height 3, no connections, `levels:null`, notes `''`, revision `P01`, drawingTitle `Tank general arrangement`, date `todayIso`); `newConnection(model) → Connection` (shell, DN 100, height = half the tank height, angle 0, projection 150, `angleSet:true`, `pulled:null`, id unique within the model); `restoreModel(json, todayIso) → DrawingModel`; `validConnection(c) → string[]` (bad field names); `checkDrawing(model) → Issue[]` with `Issue = {kind, ids}` and `kind ∈ 'aboveTop'|'belowFloor'|'outsideBase'|'clash'|'levelAboveTop'|'angleNotSet'`; `drawingFileName(title, todayIso) → string`.

- [ ] **Step 1: Write the failing tests:**
  - `restoreModel` returns `defaultModel(today)` for `'{bad'`, `'null'`, `'{}'`. It fills missing title fields from the defaults, drops a `connections` that is not an array, and fills a connection's missing fields from `newConnection` defaults. It never throws. A round trip `restoreModel(JSON.stringify(m))` deep-equals `m`.
  - `validConnection`: DN `''`/0/−5 → includes `'dn'`; shell height `NaN` → `'height'`; base offset −1 → `'offset'`; projection −1 → `'projection'`; angle `NaN` → `'angle'`; a good row → `[]`. A height out of the tank's range is **not** invalid (that's a check).
  - `checkDrawing`, tank D 3 m, H 4 m:
    - shell DN 200 at height 3.95 → `aboveTop`; at 0.05 → `belowFloor`; at 2.0 → neither;
    - base DN 200 at offset 1.45 → `outsideBase`; at 1.35 → none;
    - two shell DN 200 at the same height, angles 0 and 5 (gap R·Δθ ≈ 131 mm < 200) → one `clash` with both ids; angles 0 and 10 (≈ 262 mm) → none; angles 358 and 3 → clash across the seam;
    - same angle, heights 1.0 and 2.0 → no clash;
    - two base DN 150 whose plan circles overlap → clash;
    - levels with `controlling: 4.2` on H 4 → `levelAboveTop`;
    - a pulled row with `angleSet:false` → `angleNotSet`;
    - invalid rows are skipped by every check.
  - `drawingFileName({projectNumber:'P-123', drawingTitle:'Tank GA / east', revision:'P01'}, '2026-12-16')` === `'P-123_Tank GA - east_P01.pdf'` (characters `\/:*?"<>|` → ` - ` collapsed to a single ` - `, trimmed); all three blank → `'HydroSizer_Drawing_2026-12-16.pdf'`.

- [ ] **Step 2: Run** the test file. Expected: FAIL on the missing exports.

- [ ] **Step 3: Implement the Task 2 exports.** Clash between shell rows: `Δθ = min(|a−b|, 360−|a−b|)` in radians, `R = diameter/2`, clash when `hypot(R·Δθ, Δh) < (dn₁+dn₂)/2000`. Each clashing pair is one issue.

- [ ] **Step 4: Run** `npm test`. Expected: PASS.

- [ ] **Step 5: Commit:** `feat(hydrosizer): drawing model, restore and checks`.

### Task 3: Pull from Tank sizing, and level bands

**Files:** Modify `assets/js/tank-drawing-core.js`, `tests/tank-drawing-core.test.js`

**Interfaces:**
- Consumes: `newConnection`, `defaultModel`; the page's `readTankInput()` shape (`{tankDiameter, outlet:{orientation, dn, datumHeight}, inlet:{invert, dn}, overflow:{on, dn}}`) and `HydroCore.calcTank` result (`{ok, datum, mwl, twl, controllingLevel, top}`).
- Produces: `pullFromTank(tankInput, tankResult, existing /* DrawingModel|null */, todayIso) → DrawingModel`; `bands(levels, tank) → Band[]` with `Band = {name, from, to, depth, volume}` (m, m, m, m, m³).

- [ ] **Step 1: Write the failing tests.** Build the input with `calcTank` from `hydro-core.js` so the numbers are real:
  - Horizontal outlet, overflow on: the model has `tank.diameter = tankDiameter`, `tank.height = result.top`, and rows in the order Inlet, Outlet, Overflow, all shell. Inlet height = `invert + dn/2000`; Outlet height = `datumHeight`; Overflow height = `result.twl + dn/2000`. Angles are 0/180/90 with `angleSet:false` and `pulled` set. `levels` = `{datum, datumLabel:'Outlet CL', mwl, twl, controlling: controllingLevel}`.
  - Vertical outlet: the Outlet row is `location:'base'`, offset 0, and `datumLabel` is `'Outlet inlet plane'`.
  - Overflow off: no Overflow row.
  - Re-pull with `existing`: a hand-added "Drain" row is kept after the pulled rows. The user's angle (with `angleSet:true`), projection, notes and service on the pulled Inlet row are kept while its DN and height update. Overflow turned off removes the pulled Overflow row. The outlet flipped to vertical turns the Outlet row into a base row and keeps its angle and notes. Title and notes come from `existing`.
  - `pullFromTank` with `tankResult.ok === false` throws `Error('Fix the Tank sizing inputs first.')`.
  - `bands`: for a pulled model, five bands in floor-up order with the exact names. Each has `from`/`to` per the spec table (Freeboard ends at `tank.height`), and `volume = π·D²/4·depth`. With TWL controlling, Ullage is omitted. After shrinking `tank.height` below `controlling`, Freeboard is omitted and no band has `depth ≤ 0` or a negative volume. Changing `tank.diameter` changes the volumes. `bands(null, tank)` returns `[]`.

- [ ] **Step 2: Run.** Expected: FAIL.

- [ ] **Step 3: Implement `pullFromTank` and `bands`.** Omit a band when `depth ≤ 1e-9`.

- [ ] **Step 4: Run** `npm test`. Expected: PASS.

- [ ] **Step 5: Commit:** `feat(hydrosizer): pull a drawing from tank sizing; level bands`.

### Task 4: Sheet frame: scale, zones, schedule, volumes, notes, title block, pages

**Files:** Modify `assets/js/tank-drawing-core.js`, `tests/tank-drawing-core.test.js`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces: `ZONES` (starting values below, tunable at the sign-off checkpoint), `ANNOT = 18` (sheet mm reserved around each view for tags and dimensions); `chooseScale(model) → {denominator, standard}`; `wrapText(s, sizePt, widthMm) → string[]`; `buildSheet(model) → {pages: Primitive[][], scale: {denominator, standard}, issues: Issue[]}`. Task 5 adds the views to `pages[0]`.

Starting zones (sheet mm):
```
PLAN     {x:10,  y:10,  w:145, h:120}   FRONT {x:10,  y:130, w:145, h:157}
INFO     {x:155, y:10,  w:145, h:120}   SIDE  {x:155, y:130, w:145, h:157}
SCHEDULE {x:300, y:10,  w:110, h:227}   TITLE {x:300, y:237, w:110, h:50}
```
INFO holds the volumes table (top, only when there are levels) and the notes (fixed note, then the user's notes).

- [ ] **Step 1: Write the failing tests:**
  - `chooseScale`, a property test over tanks (D, H) ∈ {(1,1), (3,4), (2,12), (8,3), (30,10)} with one 150 mm shell connection and, for one case, a 300 mm base projection. The chosen scale fits every view: plan extent `D·1000 + 2·maxShellProjection`, elevation width the same, elevation height `H·1000 + maxBaseProjection`, each `/denominator + 2·ANNOT ≤` its zone. When `standard`, the next smaller standard denominator does not fit. Pinned values: (3,4) → 1:50 standard; (30,10) → `standard:false` with a whole-number denominator, the smallest that fits.
  - `wrapText`: no line's estimated width (`chars × 0.55 × size × 0.3528` mm) exceeds `widthMm`; a single unbreakable 200-character word is hard-broken; `''` → `[]`.
  - `buildSheet(defaultModel(today))`: `pages.length === 1`. There is a text primitive equal to `STAMP`, one equal to `FIXED_NOTE` (or its wrapped lines joined), one containing `SCALE 1:` and `@ A3`, and the title fields' values. The schedule header holds `Tag`, `Service`, `DN`, `Location`, `Height / offset (mm)`, `Angle (°)`, `Projection (mm)`, `Notes`, and the text `No connections`. No primitive mentions YTL, Wessex or Harvey.
  - 6 valid connections → one schedule row per connection, tags `N1`…`N6` in order, heights in whole mm (`1250` for 1.25 m).
  - 40 connections → `pages.length === 2`, and every tag `N1`…`N40` appears exactly once across the pages' schedule text. Page 2 has the title block and the stamp. 12 connections → 1 page.
  - Pulled model → a volumes table with the five (or fewer) band names and volumes to 1 dp. Unpulled → no `Dead volume` text anywhere.
  - Review focus 1: `tank.diameter = NaN` → the sheet still has the frame, title block and the text `Enter the tank diameter and height`, and no numeric field of any primitive is NaN. A connection with `dn:''` is not in the schedule.
  - Review focus 2: a 500-character note, an 80-character project name and a 40-character service → every primitive lies inside `[10, 410] × [10, 287]` (for text, check `x ± estimated width` with the same estimate as `wrapText`).
  - Every text primitive's `text` equals `sheetText(text)`.

- [ ] **Step 2: Run.** Expected: FAIL.

- [ ] **Step 3: Implement `chooseScale`, `wrapText` and `buildSheet`.** Draw the border, the zone rules, the title block cells (Project, Project no., Title, Rev, Drawn, Date, Scale), the third-angle symbol (a truncated cone's two views: a trapezoid beside two concentric circles, per BS 8888), the stamp in bold across the title block's full width, the schedule (wrapping Service and Notes in their cells), the volumes table and the notes. Schedule text starts at 7 pt and steps down by 0.5 pt to a minimum of 5.5 pt before rows move to a continuation page. Every text passes through `sheetText`.

- [ ] **Step 4: Run** `npm test`. Expected: PASS.

- [ ] **Step 5: Commit:** `feat(hydrosizer): drawing sheet frame, schedule and title block`.

### Task 5: The three views and the level bands

**Files:** Modify `assets/js/tank-drawing-core.js`, `tests/tank-drawing-core.test.js`

**Interfaces:**
- Consumes: `planPoint`, `projectShell`, `faceHalfWidth`, `bands`, `chooseScale`, `ZONES`, `ANNOT`.
- Produces: `viewFrames(model, denominator) → {plan:{cx, cy}, front:{cx, floorY}, side:{cx, floorY}}` (sheet mm). The plan centre and front centre share `cx`; the front and side share `floorY`; `floorY` leaves room for the deepest base projection. `buildSheet` now also draws the views on `pages[0]`.

Sheet mapping (k = 1000/denominator, metres to sheet mm):
- plan: `X = plan.cx + p.x·k`, `Y = plan.cy − p.y·k`
- front: `X = front.cx + projectShell('front', R, θ).x·k`, `Y = front.floorY − h·k`
- side: the same with `'side'` and `side.cx`

- [ ] **Step 1: Write the failing tests.** For each, find primitives by a `tag` property (`text === 'N1'`) or by geometry:
  - `viewFrames`: `plan.cx === front.cx`; `front.floorY === side.floorY`; the plan circle (D·k/2) and its stubs fit in PLAN with ANNOT; the elevations fit FRONT and SIDE.
  - Plan: a shell row at 90° has its tag bubble to the right of `plan.cx`; at 0°, above `plan.cy` (smaller Y). There is a datum arrow labelled `0°` above the circle, and texts `90°`, `180°`, `270°`. A base row is a dashed circle (`dash !== null`) of radius `dn/2/denominator` at `planPoint(offset, angle)`.
  - Front: a shell row at 0° (far) → its ellipse has a dash pattern; at 180° (near) → solid, with ellipse `rx ≈ dn/2/denominator` (face square-on); at 90° → solid, `rx ≈ 0`, with stub lines reaching `front.cx + (R + projection/1000)·k`.
  - Side: a row at 270° is dashed and one at 90° is solid.
  - Every valid connection's tag text appears once in each of the plan, front and side zones; each shell row's angle (e.g. `135°`) appears as text in the plan zone.
  - Base row in the front view: a stub below `floorY` of length `projection/denominator`.
  - Levels on a pulled model: in the front zone only, a chain-dashed line per level boundary with the label pattern `TWL +4850` (whole mm), tinted rects per band, and no band text in the side or plan zones. Unpulled → none of these.
  - Dimensions: the front view carries the overall height (`tank.height·1000` in whole mm) and the internal diameter text `ID 3000` for a 3 m tank.

- [ ] **Step 2: Run.** Expected: FAIL.

- [ ] **Step 3: Implement `viewFrames` and the view drawing.** Shell stub in an elevation: two lines from the shell to the face at `h ± dn/2000`, then an ellipse at the face with `rx = faceHalfWidth(view, dn, θ)/denominator` and `ry = dn/2/denominator` (both sheet mm). Use dash `[2, 1]` for far-side items and `[6, 1, 1, 1]` for level chain lines; band tints are pale and distinct (builder's choice), drawn beneath the shell lines. Connection heights go either as dimension lines or as height labels (spec: builder's call, legible with 8+ connections).

- [ ] **Step 4: Run** `npm test`. Expected: PASS, and the Task 4 border and NaN tests still pass with views present.

- [ ] **Step 5: Commit:** `feat(hydrosizer): plan, front and side views with level bands`.

### Task 5R: Restyle the sheet to the approved mock-up; scale choice; volumes toggle

Added 2026-12-16, after Harvey saw the first render ("unbelievably ugly") and approved a mock-up drawn in the Tank sizing tab's style. He also asked for a choice of scale and a volumes on/off toggle. **The reference is `docs/superpowers/specs/2026-12-16-hydrosizer-drawings-mockup.svg`.** Read it. Its colours, line weights, text sizes and arrangement are the target, and they win over Task 4/5 wording where the two differ.

**Files:** Modify `assets/js/tank-drawing-core.js`, `tests/tank-drawing-core.test.js`

**Interfaces:**
- Primitive extensions (renderers in Tasks 6/7 must honour them):
  - every drawn primitive may carry `stroke` (`'#rrggbb'`, default ink `#1c1917`);
  - `rect` may carry `rx` (corner radius, mm);
  - `text` may carry `color` (default ink) and `spacing` (letter spacing, mm).
  - Fills stay solid hex, with no opacity. Tints are pre-blended over white.
- `PALETTE` (exported): `{ink:'#1c1917', muted:'#78716c', rule:'#e7e5e4', hatch:'#d6d3d1', lead:'#a8a29e', green:'#1d3a2b', water:'#dbe0dd', waterDeep:'#bbc4bf', waterFaint:'#eef1ef', white:'#ffffff'}`.
- Model fields (add to `defaultModel` and `restoreModel`, with old stored drawings defaulting):
  - `scale: 'auto' | number` (default `'auto'`; a number must be one of `STANDARD_SCALES`);
  - `showVolumes: boolean` (default `true`).
- `scaleFits(model, denominator) → boolean`.
- `chooseScale(model) → {denominator, standard, fallback}`:
  - when `model.scale` is a number that fits, use it, with `fallback:false`;
  - when it is a number that does not fit, use Auto, with `fallback:true`;
  - Auto is as before.
- `buildSheet(...).issues` gains `{kind:'scaleFallback', ids:[], requested}` when `fallback` is true.
- Volumes shown = `model.levels && model.showVolumes`. When false, there are no water fills, level column, inside depth dims or volumes table.

**Layout (sheet mm), replacing `ZONES`/`ANNOT`:**
- Zones:
  - `PLAN {x:10, y:10, w:160, h:117}`
  - `INFO {x:170, y:10, w:130, h:117}`
  - `FRONT {x:10, y:127, w:160, h:160}`
  - `SIDE {x:170, y:127, w:130, h:160}`
  - `SCHEDULE {x:300, y:10, w:110, h:216}`
  - `TITLE {x:300, y:226, w:110, h:61}`
- Per-view annotation margins replace the single `ANNOT`:
  - plan: 5 on every side;
  - front: left 14, right 42 (the level column), top 4, bottom `max(12, maxBaseProjection/den + 8)`;
  - side: left 8, right 8, top 4, bottom as front.
- The plan centre and front centre share x; the front and side share `floorY`.

- [ ] **Step 1: Write the failing tests:**
  - The mock-up's example tank must pick 1:50 under Auto: `calcTank` with D 5, working volume 100, freeboard 0.5, horizontal outlet DN200 at 0.6, inlet invert 6.4 DN300, overflow on DN300, pulled, plus a drain DN150 at 270° h 0.15, a vent DN100 at 45° h 6.95, and a base DN100 at 135° offset 1.5 with projection 200.
  - `scaleFits` agrees with `chooseScale` for every standard scale: Auto is the smallest fitting denominator.
  - `model.scale = 20` on that tank → falls back to 50, `fallback:true`, and the `scaleFallback` issue appears.
  - `model.scale = 100` → 100, with no fallback.
  - `restoreModel` of a stored drawing without `scale`/`showVolumes` → `'auto'`/`true`; `scale: 33` → `'auto'`.
  - `showVolumes:false` on a pulled model → no primitive with `fill` of `PALETTE.water` or `PALETTE.waterDeep`, no `Dead volume` text, and no level column text (`+6386`). Turning it back on restores them, because the levels are untouched.
  - Front view with volumes:
    - a `rect` filled `PALETTE.waterDeep` from the floor to MWL, and one filled `PALETTE.water` from MWL to TWL;
    - a `line` stroked `PALETTE.green` at TWL;
    - freeboard hatch lines (stroke `PALETTE.hatch`) all inside the shell between the controlling level and the top;
    - ground hatch below `floorY`;
    - level-column texts `+7200`, `+6700`, `+6386`, `+1293`, `+600` to the right of the shell, never closer than 3 mm vertically to each other (they are pushed apart like the tank tab's labels);
    - inside depth dims `Freeboard 500` and `Working 5093` with `100.0 m³`.
  - Tags are pills (`rect` with `rx > 0`, stroke `PALETTE.green`), with the tag text in `PALETTE.green`. In the front view a shell tag reads `N1 +6550`.
  - View titles are exactly `PLAN · ROOF OMITTED`, `FRONT · FROM 180°`, `SIDE · FROM 90°`, each with a green dot. Under the front view: `Ø 5000 internal · levels in mm above floor`.
  - The title block has a `rect` filled `PALETTE.green` holding the stamp text in `PALETTE.white` bold, and cells labelled `PROJECT`, `TITLE`, `PROJECT NO.`, `DRAWN`, `DATE`, `REV`, `SCALE`, `PROJECTION`.
  - The schedule and volumes tables use `PALETTE.rule` row rules and have no full cell grid.
  - Existing guarantees still hold: no primitive outside the border, no NaN, every text equals `sheetText(text)`, each view primitive inside its zone, and the 40-connection continuation page.
  - Update the Task 4/5 tests whose wording or geometry the mock-up replaces. Do not drop their intent.

- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement the restyle** to the mock-up. Hatching is clipped line segments computed in the core. The plan datum is the small green arrow with `0°` and `datum` at the plan zone's top-right. Plan and side interiors get `PALETTE.waterFaint` when volumes are shown.
- [ ] **Step 4: Render and compare.** Run the controller's sample script: `node .superpowers/sdd/2026-12-16-hydrosizer-drawings/sample.mjs D:/ClaudeCode/harveydeason-site-drawings`. It writes `sample-p1.svg` next to itself. It does not yet draw `stroke`, `color`, `rx` or `spacing`, so extend its tiny SVG writer for them. Compare the result with the mock-up by reading both SVGs, and fix anything that reads differently. Then run `npm test`.
- [ ] **Step 5: Commit:** `feat(hydrosizer): drawing sheet in the tank-tab look; scale choice; volumes toggle`.

### Task 6: The Drawings tab on the page, with the SVG preview

**Files:** Modify `tools-src/hydrosizer.html` (tabs near line 285, `switchTab` near line 524, the module script near line 1559)

**Interfaces:**
- Consumes: every core export above; the page's existing `lastTank`, `lastTankInput`, `switchTab`, the `dn-list` datalist, and the card, `fld`, `seg`, `checks` and chip classes.
- Produces (page globals, used by Task 7): `drawingModel` (the current DrawingModel), `renderDrawing()`, `primitivesToSvg(prims) → string`.

- [ ] **Step 1: Add the tab button** `id="tab-drawings"` labelled **Drawings** (a simple ruler or sheet icon in the same SVG style), and a `#panel-drawings` panel with class `panel-hidden`. Extend `switchTab` to three tabs. Calling `switchTab('drawings')` calls `renderDrawing()`.
- [ ] **Step 2: Build the input column** per the spec's "Inputs" section:
  - **Title block** card.
  - **Tank** card, with the **Pull info from tank sizing** button first. It calls `pullFromTank(lastTankInput, lastTank, drawingModel, today)`. When it throws, show the error text in the card.
  - **Connections** card: one row per connection with Service, Shell/Base `seg`, DN (`list="dn-list"`), Height or Offset (label switches with location), Angle, Projection, Notes, and remove; then **Add connection** (`newConnection`). Pulled rows show a small "from Tank sizing" mark. A row with `angleSet:false` shows "angle not set yet: check before export" until its angle is edited (editing sets `angleSet:true`).
  - **Remove levels** link, shown only when `levels` is set; it sets `levels = null`.
  - **Notes** textarea.
  - Invalid fields (`validConnection`) get the tank tab's invalid-field styling.
- [ ] **Step 3: Preview.** A wide card holding `<svg id="d-sheet" viewBox="0 0 420 297">` with a white background in both modes. `primitivesToSvg` maps types one-to-one. Text uses `font-family: Helvetica, Arial, sans-serif`, `font-size = size × 0.3528` (pt to mm), and `text-anchor` from `align`. Dash arrays pass through in mm. Only `pages[0]` is previewed; when there are 2 pages, a hint says "Schedule continues on page 2 of the PDF."
- [ ] **Step 4: Chips.** Render `issues` from `buildSheet` as warning chips in a **Checks** list, naming tags (e.g. "N2 and N4 clash", "N3 sits above the top of the tank"), plus a "non-standard scale 1:263" chip when `standard` is false.
- [ ] **Step 5: Persistence.** Every change saves `JSON.stringify(drawingModel)` to `localStorage['hs-drawing']` and re-renders. On load, `drawingModel = restoreModel(localStorage['hs-drawing'], today)`.
- [ ] **Step 6 (controller, after review): Verify in the browser.** `preview_start` with the `site` config from `.claude/launch.json`, served from the worktree. Open `http://localhost:5050/tools-src/hydrosizer.html` and check each of these:
  - The Pipe and Tank tabs still work.
  - On Drawings: Pull from the default tank gives three rows and five bands.
  - Add a Drain at 270° and an angle-clashing row; the clash chip appears.
  - Reload: everything is restored.
  - Clear the diameter: the placeholder text shows, with no console errors.
  - Dark mode: the sheet stays white.
  - Phone width (375 px): one column.
  - `read_console_messages` with `onlyErrors`: none.
  Take a screenshot.
- [ ] **Step 7: Commit nothing for this file** (tools-src is git-ignored). Note in the progress log that the page changed and where the copy lives.

### Task 7: Vector PDF export, and the sign-off checkpoint

**Files:** Modify `tools-src/hydrosizer.html` (`exportReport` near line 1491)

**Controller's ruling (2026-12-16):** the PDF renderer is pure, so it lives in the core and is tested in node. Steps 0–2 are the implementer's. Steps 3–5 are the controller's: the browser and the sign-off.

**Files:** also modify `assets/js/tank-drawing-core.js` and `tests/tank-drawing-core.test.js`.

**Interfaces:**
- Consumes: `buildSheet`, `drawingFileName`, `drawingModel`.
- Produces:
  - `primitivesToPdf(pdf, prims)`, exported from `tank-drawing-core.js`. It calls only methods of the jsPDF instance passed in, with no DOM.
  - `renderSheetPdf(JsPDF, model) → pdf`, in the core: a new A3 landscape mm document, one page per `pages[i]`.
  - `exportDrawingPdf()`, in the page: `renderSheetPdf(window.jspdf.jsPDF, drawingModel).save(drawingFileName(drawingModel.title, today))`.

- [ ] **Step 0 (core, TDD).** Write these tests:
  - A recording fake jsPDF (methods push `[name, ...args]`). A dashed line produces `setLineDashPattern([2,1],0)`, then `line(...)`, then a reset `setLineDashPattern([],0)`.
  - A bold right-aligned text produces `setFont('helvetica','bold')`, `setFontSize(size)`, then `text(text,x,y,{align:'right'})`.
  - A filled rect without a line uses style `'F'`; with a line, `'FD'`.
  - `renderSheetPdf` with 40 connections calls `addPage` exactly once.
  - One test loads the real vendored jsPDF in node. Plain `require` does not work, because the package is `"type":"module"` and so returns an empty namespace. The controller checked that this works instead: read the file, wrap it as `(function(module,exports,require){…})` with `vm.runInThisContext`, call it with a fake `module`, and take `module.exports.jsPDF`. The test checks that `renderSheetPdf(...).output()` matches `/MediaBox \[0 0 1190\.5\d* 841\.8\d*\]/` (A3 landscape) and contains the text `NOT FOR CONSTRUCTION`. The controller also confirmed jsPDF writes `°` and `³` as themselves with helvetica.
  
  Commit: `feat(hydrosizer): vector PDF renderer for the drawing sheet`.
- [ ] **Step 1: Route the export.** At the top of `exportReport`, when `#panel-drawings` is showing, call `exportDrawingPdf()` and return. The Pipe and Tank paths are untouched.
- [ ] **Step 2: Implement `primitivesToPdf`/`renderSheetPdf` (core) and `exportDrawingPdf` (page).** `renderSheetPdf` uses `new JsPDF({orientation:'landscape', unit:'mm', format:'a3'})`, one page per `pages[i]`. Map the primitives as follows:
  - `line` → `pdf.line`
  - `polyline` → `pdf.lines` or a path
  - `circle` → `pdf.circle`
  - `ellipse` → `pdf.ellipse`
  - `rect` → `pdf.rect`, with style `'F'`, `'S'` or `'FD'`
  - `text` → `pdf.setFont('helvetica', bold ? 'bold' : 'normal')`, `setFontSize(size)`, `pdf.text(text, x, y, {align})`
  - `lw` → `setLineWidth`
  - `dash` → `setLineDashPattern(dash, 0)`, reset to `[]` after each primitive
  - `fill` → `setFillColor`
  
  Save as `drawingFileName(drawingModel.title, today)`.
- [ ] **Step 3 (controller): Check the characters.** In the browser, export a drawing whose texts include `°` and `³`. Load the PDF bytes (`pdf.output('arraybuffer')`) with the vendored `/assets/vendor/pdf.min.js`, and read page 1's `getTextContent()`. Confirm `°` and `³` come back as themselves and that `STAMP` is present as real text, which proves the export is vector. If `°` or `³` is mangled, extend `sheetText` to map it (`°` → ` deg`, `³` → `3`), add the case to the Task 1 test, run `npm test`, and commit that change.
- [ ] **Step 4 (controller): Render for sign-off.** A node script in the plan workspace builds the model with `calcTank` + `pullFromTank` (default tank-tab values) plus a drain at 270°, a vent near the top at 45° and one base connection. It writes the PDF with `renderSheetPdf` and the vendored jsPDF. Check it in the browser pane: zoom in on the schedule and confirm the text is crisp.
- [ ] **Step 5 (controller): STOP: sign-off checkpoint.** Send Harvey the PDF (`SendUserFile`). Ask whether the sheet reads right to him and what he would change before polishing. Tune `ZONES`, sizes and weights from his answer, updating any pinned test values, before Task 8.

### Task 8: Visual pass, guard strings, preview image, hand-over

**Files:** Modify `tools-src/hydrosizer.html`, `scripts/tool-must-have.json`, `assets/img/previews/hydrosizer.webp`

- [ ] **Step 1: Visual pass** on the tab's inputs and preview card with the `frontend-design` skill, keeping the site's tokens and the existing card, chip and segmented idioms (the sheet itself stays a plain drawing). Re-check light, dark and phone width in the browser.
- [ ] **Step 2: Add guard strings.** Add `hydrosizer.html` to `scripts/tool-must-have.json` with `"exportDrawingPdf"`, `"tank-drawing-core.js"` and `"tab-drawings"`. Run `npm test`. Expected: PASS.
- [ ] **Step 3: Regenerate the preview.** Match the existing `assets/img/previews/hydrosizer.webp` pixel size: render the Drawings tab with a pulled tank using the page's vendored html2canvas, scale it to that size, and convert it with `canvas.toBlob(…, 'image/webp')`. No new tools. (Controller.)
- [ ] **Step 4: Commit:** `feat(hydrosizer): Drawings tab polish, lock guard and preview`.
- [ ] **Step 5: Hand-over note to Harvey.** Give him:
  - where the edited `tools-src/hydrosizer.html` lives: `D:\ClaudeCode\harveydeason-site-drawings\tools-src\`;
  - that `lock-tools` re-encrypts **every** page in `tools-src/`, so the other pages in that folder must be the latest before he locks (the must-have list refuses a page missing a shipped fix, but check it passes);
  - the branch name, and that nothing is pushed.
  
  Push or open a PR only on his say-so.
