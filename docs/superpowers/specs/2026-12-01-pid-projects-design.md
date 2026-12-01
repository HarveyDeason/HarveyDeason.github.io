# P&ID tool: projects (one register per project, with a switcher)

Status: draft for approval. Nothing is built. Updated after the user's answers: the folder chip reads "linked to hub", copies (not a shared
library) are accepted, and "last saved by" is wanted.

## Why

One person manages the P&IDs for several sites (Site A, Site B, ...). Each site has its own drawings, families and tags, and the same tag
may legitimately exist on two sites. Today the whole register is one place: a tag on drawings in two different families is always a clash,
so Site A's `21-V-1` and Site B's `21-V-1` are flagged against each other. Clashes *inside* a site must stay visible; clashes *between*
sites must not exist.

The fix is a layer above the register: a **project**. Each project is a complete, separate register (drawings, revisions, families,
clashes, symbol checks, archive). The user connects one top folder, picks a project, and switches projects without reconnecting.

The tool is also meant to be sold one day, and the user expects to licence it. A project is a clean customer/site boundary, and the top
folder can later be tied to a licence.

## Goals

- Site A's data and Site B's data can never mix: not on screen, not in memory, not on disk.
- Clashes, families, comments of a drawing, reports and exports are all per project, with no change to how they work inside a project.
- Switch project from the header without choosing a folder again.
- Make the user's existing register the first project, in place, with nothing moved or rewritten except two small marker fields.
- A start screen that shows every project at a glance (the portfolio view).
- Rename a project. Create a project, optionally starting from another project's symbol library, standards and families.

## Non-goals (this version)

- No accounts, server or sign-in. Licensing is only *left room for*: a workspace file (below) is the place a licence would attach later.
- No cross-project search or "where else is this tag used". Projects are never loaded together.
- No comments column in the portfolio view (the user asked for it to be left out).
- No delete or archive of a project from the tool. To remove one, delete its folder; it then drops off the list.
- No shared symbol library or standards between projects. Each project has its own copy (see Decisions).
- No change to the clash rule, the families or the symbol check inside a project.

## Anti-goals (a failure even if it technically works)

- Any path by which one project's tags, drawings, families, PDFs or comments are written into another project's folder or shown under
  another project's name. This outranks every other goal.
- A silent change to what an existing user sees when they open their folder.
- A project switch that leaves the user unsure which project they are in.

## Constraints from how the tool works today

- The tool is a static page; the data lives in folders the user connects (File System Access API). A connected root folder gives access to
  its subfolders without another prompt. Folder handles are not remembered between visits, so the user still picks the top folder each
  visit.
- A register is a folder: `register.json`, `archive/` (PDFs), `backups/`, plus `standards/` and `libraries/` (the standard pack and symbol
  legends) in the same folder.
- `resolveConnectMode` (`assets/js/pid-comments.js`) today decides between *legacy* (the connected folder is the register) and *hub-root*
  (a folder holding `hub-data.json`, with the register in a subfolder). When more than one subfolder holds a `register.json` it silently
  picks the alphabetically first.
- Connecting **merges** the folder's register into what is already in memory (`mergeState`). This is why leakage is the main risk.
- Saves are debounced (1.5 s) and write `register.json`, a backup when something is lost, and archive PDFs.
- `hub-data.json`, owned by the Comments Hub, sits in the top folder and is read by other tools. Project subfolders must not disturb it.
- Public modules in `assets/js/` go live on merge; the page itself is gitignored, locked by `scripts/lock-tools.mjs`, and the user relocks
  before each page change.

## Approaches considered

1. **One register per project, with a switcher** (chosen). Clean boundary, one project in memory at a time so the register stays small and
   saves stay fast, folder sharing gives per-project access control. Cost: a safe switch, a layout, a migration.
2. **One register, with a project field on each drawing.** Switching is a filter. Rejected: one file five times larger (the slowness already
   fought), every save touches every site, no per-site access, and a bug in the filter *is* a leak.
3. **Option 1 plus a summary file per project** so the top folder can show an overview. Chosen as part of this design; the summary is small
   counts only, never tags.

Considered and rejected for the switch itself: reloading the page to guarantee a clean slate. It would discard memory completely, but it
loses the folder handle (re-prompting for permission) and so is a worse experience. The explicit reset plus the id guard below gives the
same safety.

## The design

### Layout on disk

```
<top folder>                  the "workspace": the folder the user connects
  workspace.json              { format: 1, id, name, createdAt }   one per top folder; the later attachment point for a licence
  hub-data.json               untouched (Comments Hub)
  <project folder>/
    project.json              { format: 1, id, name, createdAt, renamedAt }   id is permanent and random
    register.json             as today, plus "projectId": the id above
    archive/  backups/  standards/  libraries/        as today
    summary.json              { format: 1, projectId, savedAt, savedBy, drawings, tags, clashes, review, sheetsChecked, sheetsTotal, redShapes }
```

- The project list is found by scanning the top folder's subfolders for `project.json`. There is no shared list file to conflict over.
- A project's display **name** lives only in `project.json`. Renaming changes that name and `renamedAt`; the folder name and the id never
  change (a browser cannot reliably rename a folder). The folder name may drift from the name; the screen always shows the name.
- Unknown `format` higher than the tool knows: refuse that project with "made by a newer version of the tool", never write to it.

### Opening

1. The user connects a folder. The tool classifies it: **workspace** (has `workspace.json`, or subfolders that are projects or unmarked
   registers) or **project/legacy** (has `register.json` directly, as today).
2. A workspace opens the project last used *in this browser* (stored per workspace id in `localStorage`, never in the shared folder, so one
   person's choice does not switch another's). If none, or it no longer exists, the start screen shows. With exactly one project, open it.
3. A folder holding `register.json` directly keeps working exactly as today, as a single project, with a note offering to set up projects.

### Adopting the existing register as the first project

- A subfolder that has `register.json` but no `project.json` is an *unmarked register*. The tool lists every one of them (no more silent
  "first one wins") and offers **Use as a project**, prefilled with the folder's name.
- Adopting writes `project.json` and stamps `projectId` into `register.json` and `summary.json`. Nothing is moved, copied or deleted.
- The user's folder is a hub root ("linked to hub"), so there are two shapes to handle. **(a) The register is in a subfolder** (conventionally
  `P&ID Register`): that subfolder is adopted in place and becomes project one; new projects sit beside it. **(b) `register.json` sits
  directly beside `hub-data.json`** (the combined layout): nothing can be moved safely from a browser, so the top folder itself is project
  one (it gets a `project.json`, and is listed first as a *root project*), and new projects are subfolders. Its own `archive/`, `backups/`,
  `standards/` and `libraries/` are never mistaken for projects because they have no `project.json`.
- A plain legacy folder (register folder connected directly, no `hub-data.json`) keeps working as a single project; the tool asks them to
  connect the folder that contains it to set up projects.
- `workspace.json` is created on first adoption or first new project.

### Switching, and keeping projects apart

Two independent guards, so a bug in one cannot cause a leak.

**Guard 1: a full reset on every switch.** Switching = finish the pending save, then clear *every* piece of per-project state (tags, drawings,
revisions, families, PDF caches and the archive-known set, family index, clash places, comment maps, the open sheet and its caches, symbol
check results and worker caches, report state, undo/pending state, timers), then load the other project. One `resetProjectState()` owns the
list; a test loads data into project A, switches to an empty B, and asserts every container is empty. If a save is in flight or fails, the
switch is blocked with a message.

**Guard 2: a project id check on every read and write.** Every `register.json` carries `projectId`, matching `project.json`.
- Loading or merging a register whose id differs from the project being opened is refused.
- Every save captures the project it started for. Just before writing, it checks that the current project still has that id and that the id
  on disk matches; if not, it aborts without writing, and says so. A late save from A can therefore never land in B's folder, and a stale
  in-memory state can never be written into the wrong register.
- Archive and backup writes go through the same check.
- Scanning the workspace flags two folders with the same id (a copied folder): the copy is offered **Give this copy its own id** before it
  can be opened for writing.

The header always shows the project name; reports, CSV and PDF exports, and the symbol report carry the project name in the file name and
on the page.

### New project

A **New project** dialog: name, then options if another project exists:
- Start with the **symbol library and standards** from [project] (copied into the new project's folder; the existing project's own files are
  never touched).
- Start with the **families** from [project] (copied; drawings are not).

Both default on when a project exists. A new project is created as a folder with `project.json` first; its `register.json` is written on the
first save, as the tool does now. Names are made safe for a folder and unique; duplicate display names are warned about.

### Rename

From the project menu. Edits `project.json` only. A rename made while another person has the workspace open takes effect on their next
read of the list; the id keeps both sides referring to the same project.

### Portfolio (start screen)

One row per project, read only from each project's `summary.json`:
**Project name · Drawings · Tags · Real clashes · For review · Symbol check (sheets checked of total, red shapes) · Last saved (date, and by whom).**
Click a row to open it. A project with no summary yet shows "Open to update". The numbers are a snapshot as of that project's last save,
with the date shown. The overview never loads another project's tags. The summary is rewritten, atomically, on every successful save of
its project.

### Who saved

The tool records no author today (the only name it keeps is the "checked by" typed into a symbol report, in the browser). So:
- The first time someone opens a project in a browser, a small prompt asks for **their name** (prefilled from the "checked by" name when
  there is one). It is kept in that browser, not in the shared folder, can be changed from the project menu, and may be left blank
  (then only the date shows).
- Each save stamps `savedBy` and `savedAt` into `summary.json`, so the start screen can show them. The name never goes into
  `register.json`, so existing registers and exports are unchanged.

## Decisions I made (flag any you disagree with)

- **Copy, not share, for the symbol library and standards** (confirmed by the user). Earlier in the discussion a shared copy at the top was proposed. A copy per
  project needs no change to where the standards code reads and writes, cannot let a legend edit change another site's results, and fits
  the "no leakage" priority. The cost is that a legend update must be applied per project; an "update from project X" action can follow.
- **Project list by scanning, not a list file**, and **last project per browser**, for the shared-folder reasons above.
- **No delete/archive in this version**, since deleting folders from a browser tool is the riskiest action in the set.
- **Format markers (`format: 1`)** on `workspace.json`, `project.json` and `summary.json` so later versions can recognise old data.
- Menu wording: **Project** on screen.

## Risks to test deliberately

- Cross-contamination: two invented projects with overlapping tags, drawings and families; switch back and forth with unsaved edits and
  a save in flight; assert nothing from A is on B's disk or screen, and that the id guard blocks a deliberately forced wrong write.
- A copied project folder (duplicate id).
- A **stale open tab** or an older cached page opening a workspace: the old logic would pick the alphabetically first register silently.
  Mitigation to design with the builder: run the old `resolveConnectMode` against the new layout in a test, and note in the release that
  tabs must be reloaded. The page cache is up to 10 minutes.
- Existing users: a legacy folder, and a hub-root folder with a `P&ID Register` subfolder, must open as before.
- Failure halfway through adoption (marker written, register not stamped, or the reverse): re-running must complete it safely.

## Delivery in slices (each its own PR, tested first)

1. `assets/js/pid-projects.js`: pure functions (classify a folder, scan, ids, safe names, marker and summary shapes, the id-check rule) and
   tests. Public module; goes live harmlessly.
2. Page: workspace detection, adoption, the reset, the id guard on load and save, the header switcher. Tested with two invented projects in
   a stand-in folder.
3. New project dialog and rename.
4. Summary file and the portfolio start screen.

## What is left to the builder

- The exact list inside `resetProjectState()`: found by reading every module-level `let`/`const` that holds register data in the page.
- The layout of the start screen and switcher, within the tool's existing look.
- File naming inside exports, as long as the project name is on every one.

## Within a project, nothing else changes

The Tags table, PAC dashboard, next-tag suggester, clash checks, families, sheets, symbol check and reports all work from the one loaded
project (`allTags`, `drawings`, `families` and the rest), so each simply relates to the current project. Starting a project empty gives
empty versions of all of them.

## Open items for the user

1. Is `register.json` in a **subfolder** (such as `P&ID Register`) of your hub folder, or **directly beside `hub-data.json`**? Both are
   handled; the subfolder case is cleaner. The user does not know yet; to be seen in Explorer at build time, and the tool can say which it
   found.
