# P&ID projects, slice 2: use projects in the page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The page opens a workspace folder, adopts the existing register as the first project, shows which project is open, switches between projects with nothing carried across, and refuses any read or write that would cross projects.

**Architecture:** Rules stay in `assets/js/pid-projects.js` (slice 1, plus a few small pure helpers added here, tested). The page (`tools-src/pid-tag-register.html`, gitignored, relocked by the user) gains: a connect path split into "pick a folder" and `connectToDirectory(dir)` (so it can be driven by a stand-in folder in tests), one `resetProjectState()` that owns every piece of per-project state, a project epoch token and the id guard on every read and write, and a header project button with a small dialog.

**Tech Stack:** ES modules + `node:test` for the helpers; the browser pane with an OPFS directory as stand-in folder for the page.

**Spec:** `docs/superpowers/specs/2026-12-01-pid-projects-design.md`

## Global Constraints

- Nothing visible changes for someone who does not set up projects: a legacy register folder, and a hub folder they decline to adopt, behave exactly as today (no `projectId`, guards pass).
- Adoption moves, copies and deletes nothing: it writes `project.json` (and `workspace.json` when absent) and stamps `projectId` into `register.json` on the next save.
- A switch is refused while a save is running, an import is being confirmed, a report or standards pack is running. A pending debounced save is flushed first.
- Per-project state is cleared in one function. Cleared at: switching project, and connecting when the memory belongs to a different project (`needsReset`). Memory that belongs to no folder yet (imports made before connecting) is kept and merged, as today.
- Comments badges keep reading `hub-data.json` from the connected top folder.
- No new project options, rename, summary or start screen (slices 3 and 4); only the bare "New project" (name only, empty) needed to use and test switching.
- Page edits via newline-aware scripts (the page is LF); `scripts/tool-must-have.json` markers added; user relocks, then the locked `tools/` is committed.

## Review Focus

- Late save: a save begun for project A whose write arrives after the switch to B writes nothing (epoch and id guard).
- Tombstones: `deletions` / `famDeletions` from A in memory when B connects would delete B's drawings; cleared by the reset and refused by the id guard.
- A register on disk with no `projectId` (older tool): opens, and is stamped on the next save even when nothing else changed.
- Switching with unsaved edits pending: flushed to the old project before the wipe.
- Disconnect then connect a different project: memory is reset, not merged.
- The hub combined layout (register beside `hub-data.json`): the top folder is a root project; new projects are subfolders; its own `archive/` etc. are not listed as projects.

---

### Task 1: small pure helpers (TDD)

**Files:** Modify `assets/js/pid-projects.js`, `tests/pid-projects.test.js`

**Interfaces:**
- Produces: `chooseProject(projects, lastId)` → `{ open: project | null, why: 'last' | 'only' | 'pick' | 'none' }`;
  `lastProjectKey(workspaceId, folderName)` → `'pidLastProject:' + (id or 'folder:' + name)`;
  `memoryOwner(projectId)` → `'p:' + id`, or `'legacy'` with no id; `needsReset(owner, token)` → `true` only when owner is set and differs from token;
  `stampRegister(state, projectId)` → copy of `state` with `projectId` (same object kept when no id);
  `needsStamp(projectId, onDiskId)` → `true` when a project is open and the register on disk does not carry its id.

- [ ] **Step 1: Write the failing tests** — `chooseProject`: last id found → `last`; unknown last with one project → `only`; unknown last with several → `pick` and `open: null`; no projects → `none`; hostile input never throws. `memoryOwner`/`needsReset`: null owner never resets; same token never resets; `p:a` vs `p:b` resets; `legacy` vs `p:a` resets; `legacy` vs `legacy` does not. `stampRegister` adds the id and leaves the input untouched; without an id returns the same state. `needsStamp('p-1', undefined)` true, `('p-1', 'p-1')` false, `(null, undefined)` false.
- [ ] **Step 2: Run** `node --test tests/pid-projects.test.js`. Expected: new tests fail.
- [ ] **Step 3: Implement** the five functions.
- [ ] **Step 4: Run** the same command. Expected: all pass.

### Task 2: the page's guts (no new screens)

**Files:** Modify `tools-src/pid-tag-register.html`, `scripts/tool-must-have.json`

**Interfaces:**
- Consumes: slice 1 `classifyFolder`, `parseProject`, `parseWorkspace`, `makeProject`, `makeWorkspace`, `newId`, `safeFolderName`, `checkProjectId`, `saveGuard`, and Task 1 helpers, as `window.PidProjects`.
- Produces in the page: `currentProject` (`{id, name, folder}` or null), `workspace` (`{id, name}` or null), `projectList`, `projectEpoch`, `memoryOwnerToken`, `resetProjectState()`, `probeWorkspaceFacts(dir)`, `connectToDirectory(dir)`, `openProject(entry)`, `adoptProject(entry, name)`, `createProject(name)`, `projectBusyReason()`, `switchProject(id)`.

- [ ] **Step 1: `resetProjectState()`** clears every per-project container found in the page (tags, drawings, revision history, deletions, family deletions, families, family index and clash places, PDF buffers and the archive-known set, open sheet documents, viewer, sheet checks, symbol check results and workers, report state and ticks, comment maps and panel, symbol library and pack state and caches, standards index, save info, timers) and raises `projectEpoch`; then repaints (`showUI(false)`, `updateAll()`, family and sheet views, chip).
- [ ] **Step 2: Connect** — split `connectFolderRun`: the picker stays; the rest becomes `connectToDirectory(dir)`: probe facts, `classifyFolder`. `single` → today's path unchanged. `workspace` → `chooseProject` (last used from `localStorage` by `lastProjectKey`); unmarked registers and the root register are offered for adoption through the dialog (Task 3); declining falls back to today's hub-root path. Before merging a register, `needsReset(memoryOwnerToken, token)` resets state. `openProject` sets `registerDir`, `currentProject`, `connectMode = 'hub-root'`, runs the shared tail (read, id check, merge, build, library, pack, comments, save).
- [ ] **Step 3: Guards** — the register read refuses a different `projectId` (alert, nothing connected, state unchanged). `buildRegisterState` stamps `projectId`; a save whose disk register lacks the id is written even when nothing else changed. Every save captures `{ startedFor, epoch, dir }`, and before backup, write and archive checks `saveGuard` and the epoch; `flushPDFsToArchive` and `archivePDF` use the captured `dir`. `disconnectFolder` clears `currentProject` and keeps the memory owner.
- [ ] **Step 4: Markers** in `scripts/tool-must-have.json`: `resetProjectState`, `connectToDirectory`, `projectEpoch`, `saveGuard`.
- [ ] **Step 5: Check** in the browser pane with an OPFS stand-in: legacy folder connects as before; no console errors. (Full scenarios in Task 4.)

### Task 3: the project button and dialog

**Files:** Modify `tools-src/pid-tag-register.html`

- [ ] **Step 1:** A project button in the header beside the folder chip (shown when connected to a workspace): the project's name and a small caret. Its menu lists the projects (current marked), "New project…" and, for a single-project workspace, nothing else.
- [ ] **Step 2:** A dialog (same card style as the delete dialog) for: choosing a project when there is no last one; "Use this folder as a project" (name field prefilled from the folder name) for unmarked registers and the root register; "New project" (name field). Creating or adopting writes `project.json` (and `workspace.json` when missing), then opens it. Duplicate display names warn.
- [ ] **Step 3:** `switchProject(id)` refuses with a plain message when `projectBusyReason()` says so; otherwise flushes a pending save, awaits it, resets, opens. The chip title names the project. Errors leave the previous project open and unchanged.

### Task 4: prove it

- [ ] Browser pane, OPFS stand-in workspace with `hub-data.json` and two invented projects whose tags and drawing names overlap, each with families and tombstones:
  1. Open A, switch to B with an edit pending in A: A's edit is on A's disk, B's disk has nothing of A's, screen and memory hold only B (tags, families, clash counts, drawings list, PAC dashboard).
  2. Start a save in A, switch to B before its write: A's late write does nothing to B's folder; no error on screen beyond the note.
  3. Force a wrong write (`registerDir` of B with A's state): `saveGuard` refuses.
  4. Switching back shows A exactly as saved.
  5. Adopt a hub subfolder register in place (nothing moved); adopt the combined layout (root project); decline adoption and get today's behaviour; a legacy folder is unchanged.
  6. A register with no `projectId` stamps on the next save.
  7. Tags table, PAC dashboard, next-tag, clashes and families all show only the open project.
- [ ] `npm test` (whole suite); read the failures, if any, by name.

### Finish

- [ ] Commit helper, tests, plan and markers; push; open the PR ("Projects, slice 2: …"); ask the user to relock (`node scripts/lock-tools.mjs`); commit the locked `tools/`; merge only when told.
