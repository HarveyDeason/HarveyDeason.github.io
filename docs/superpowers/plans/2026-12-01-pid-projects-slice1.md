# P&ID projects, slice 1: the tested helper module Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A pure, tested `assets/js/pid-projects.js` holding every rule about projects (ids, names, file shapes, folder classification, the two leak guards, summaries, portfolio rows), so later slices only wire it into the page.

**Architecture:** Pure ES module, no DOM, no files, never throws, in the style of `pid-families.js`. The page (later slices) does the real file probing and hands in plain data. It goes live on merge but nothing calls it yet, so nothing visible changes.

**Tech Stack:** ES modules, `node:test`, `node:assert/strict` (`npm test`).

**Spec:** `docs/superpowers/specs/2026-12-01-pid-projects-design.md`

## Global Constraints

- `format: 1` on `workspace.json`, `project.json` and `summary.json`; a higher `format` is refused ("newer"), never written to.
- A project id is permanent and random: `p-` + 16 lowercase hex characters. A workspace id is `w-` + 16 hex.
- Project display name: trimmed, 1 to 80 characters, no control characters. Folder name: safe on Windows, at most 60 characters, unique case-insensitively.
- Every function never throws on hostile input (`null`, numbers, objects, wrong types).
- Invented data only in tests. No client drawing names.
- Files in this repo are CRLF in the working copy; edit with the Write tool or newline-aware scripts.

## Review Focus

- A register on disk with no `projectId` (an older tool saved it and dropped the stamp): accepted and re-stamped, never refused.
- A late save started for project A while project B is current: refused as "switched", whatever the disk says.
- A copied project folder (same id twice): reported in `duplicateIds`, both listed.
- A legacy single-register folder that happens to have a subfolder holding a `register.json`: stays `single`, as today.
- A summary file copied from another project's folder: rejected (`other-project`), never shown under this project.

---

### Task 1: ids, names and the file shapes

**Files:** Create `assets/js/pid-projects.js`; Test `tests/pid-projects.test.js`

**Interfaces:**
- Produces: `FORMAT`, `newId(prefix = 'p', rand?)`, `safeFolderName(name, existing = [])`, `isDuplicateName(name, names)`,
  `makeProject({id, name, now})`, `parseProject(text)`, `makeWorkspace({id, name, now})`, `parseWorkspace(text)`,
  `renameProject(project, name, now)`.
  `parse*` return `{ok: true, project|workspace}` or `{ok: false, reason: 'unreadable'|'invalid'|'newer'}`;
  `renameProject` returns `{ok: true, project}` or `{ok: false, reason: 'empty'|'invalid'}`.

- [ ] **Step 1: Write the failing tests**
  - `newId('p', n => [0,1,2,3,4,5,6,7])` equals `'p-0001020304050607'`; default ids match `/^p-[0-9a-f]{16}$/` and two differ; prefix `'w'` gives `w-…`.
  - `safeFolderName`: `'Site A'` → `'Site A'`; `'Site: A/B?'` → `'Site AB'`; `'  ..Site A..  '` → `'Site A'`; `'CON'` → `'CON (project)'`;
    `'com1'` → `'com1 (project)'`; `''`, `null`, `7`, `{}`, `'???'` → `'Project'`; 100 characters → at most 60; `'Würzburg'` unchanged;
    `('site a', ['Site A'])` → `'site a (2)'`; `('Site A', ['Site A', 'Site A (2)'])` → `'Site A (3)'`.
  - `isDuplicateName(' site a ', ['Site A'])` true; `('Site B', ['Site A'])` false; hostile false.
  - `makeProject` gives `{format: 1, id, name, createdAt: now, renamedAt: now}`; `parseProject(JSON.stringify(makeProject(...)))` is ok and equal;
    `null`, `7`, `'x'`, `'{}'`, `'{"format":1,"id":"p-1"}'` (no name) → `invalid`/`unreadable` (never ok); `{"format":2,...}` → `newer`.
  - Same for `makeWorkspace`/`parseWorkspace`.
  - `renameProject(p, '  New name  ', t)`: name `'New name'`, `renamedAt` t, same id, original not changed; `''` and `'   '` → `empty`; 200 characters → name cut to 80;
    control characters removed; hostile project → `invalid`.
- [ ] **Step 2: Run** `node --test tests/pid-projects.test.js`. Expected: fails (module not found).
- [ ] **Step 3: Implement** the functions in `assets/js/pid-projects.js`, as specified above. Random bytes from `crypto.getRandomValues` unless a `rand(n)` is given.
- [ ] **Step 4: Run** the same command. Expected: all pass.

### Task 2: classifying a connected folder

**Files:** Modify `assets/js/pid-projects.js`, `tests/pid-projects.test.js`

**Interfaces:**
- Consumes: `parseProject` results (the page passes them in; never handles).
- Produces: `classifyFolder(facts)` where `facts = { hasWorkspaceJson, hasRegisterHere, hasHubDataHere, projectHere: parseResult|null, subfolders: [{ name, hasRegister, project: parseResult|null }] }` →
  `{ kind: 'workspace'|'single'|'empty', projects: [{folder, id, name, root}], unmarked: [name], unmarkedRoot: boolean, refused: [{folder, reason}], duplicateIds: [id] }`
  (`folder` is `''` for the connected folder itself).

- [ ] **Step 1: Write the failing tests**
  - Register here, no hub, no markers → `single`, no projects.
  - Nothing here → `empty`.
  - The user's shape (a): hub-data here, subfolder `'P&ID Register'` with a register and no marker → `workspace`, `unmarked: ['P&ID Register']`, no projects.
  - Shape (b): hub-data and `register.json` here, no marker → `workspace`, `unmarkedRoot: true`.
  - Shape (b) after adoption (`projectHere` ok) → one project `{folder: '', root: true}`, `unmarkedRoot: false`.
  - Three marked subfolders `'beta'`, `'Alpha'`, `'gamma'` with `hasWorkspaceJson` → `workspace`, projects ordered root first then `Alpha`, `beta`, `gamma`.
  - One marked and one unmarked subfolder → one project and one `unmarked`.
  - A project whose parse was `newer` → listed in `refused` with `'newer'`, not in `projects`.
  - Two projects with the same id → `duplicateIds` lists it once, and both stay in `projects`.
  - Register here, no hub, with a subfolder that holds a register → still `single`.
  - Hub-data only (no register anywhere) → `workspace` with nothing in it.
  - Hostile `facts` (`null`, `7`, `{subfolders: 'x'}`, entries that are `null`) → `empty` shape, never throws.
- [ ] **Step 2: Run** the test file. Expected: the new tests fail (`classifyFolder` not exported).
- [ ] **Step 3: Implement** `classifyFolder` as specified. The `single` rule is: register here, no hub-data, no workspace file, no valid or refused markers anywhere.
- [ ] **Step 4: Run** the test file. Expected: all pass.

### Task 3: the two guards

**Files:** Modify `assets/js/pid-projects.js`, `tests/pid-projects.test.js`

**Interfaces:**
- Produces: `checkProjectId(expected, onDisk)` → `{ok: true, restamp?: true}` or `{ok: false, reason: 'other-project'}`;
  `saveGuard({startedFor, current, onDisk})` → `{ok: true, restamp?: true}` or `{ok: false, reason: 'switched'|'other-project'}`.
  Ids are strings; any non-string counts as absent.

- [ ] **Step 1: Write the failing tests**
  - `checkProjectId('p-1', 'p-1')` ok without restamp; `('p-1', 'p-2')` → `other-project`; `('p-1', undefined)` and `('p-1', '')` → ok with `restamp: true`.
  - `checkProjectId(null, undefined)` ok; `(null, 'p-2')` → `other-project`; `('p-1', 7)` ok with restamp (non-string = absent).
  - `saveGuard({startedFor: 'p-1', current: 'p-1', onDisk: 'p-1'})` ok; `startedFor 'p-1'`, `current 'p-2'`, any `onDisk` (including `'p-2'`) → `switched`;
    `startedFor 'p-2'`, `current 'p-2'`, `onDisk 'p-1'` → `other-project`; missing `onDisk` → ok with restamp.
  - `saveGuard()`, `saveGuard(null)`, `saveGuard(7)` → `{ok: false}` and never throw.
- [ ] **Step 2: Run** the test file. Expected: new tests fail.
- [ ] **Step 3: Implement** both functions.
- [ ] **Step 4: Run** the test file. Expected: all pass.

### Task 4: summaries and the portfolio rows

**Files:** Modify `assets/js/pid-projects.js`, `tests/pid-projects.test.js`

**Interfaces:**
- Produces: `summaryFrom({projectId, savedAt, savedBy, drawings, tags, clashes, review, sheetsChecked, sheetsTotal, redShapes})` → summary object or `null` (no project id);
  `parseSummary(text, projectId)` → `{ok: true, summary}` or `{ok: false, reason: 'missing'|'unreadable'|'invalid'|'newer'|'other-project'}`;
  `portfolioRows(projects, summaries)` → `[{id, folder, name, root, summary|null, needsOpen}]` ordered by name (case-insensitive), then folder.
  `summaries` is a `Map` or plain object of id → `parseSummary` result.

- [ ] **Step 1: Write the failing tests**
  - `summaryFrom`: counts floored and made 0 when negative, `NaN` or not a number; `savedBy` trimmed and cut to 60, non-string → `''`; `format` 1; no `projectId` → `null`.
  - `parseSummary(JSON.stringify(summaryFrom(...)), 'p-1')` ok and equal; with `'p-2'` → `other-project`; `null`/`undefined` → `missing`; `'{'` → `unreadable`;
    `'[]'`/`'{}'` → `invalid`; `format: 2` → `newer`.
  - `portfolioRows`: projects `'beta'` and `'Alpha'` sort `Alpha`, `beta`; a project with no summary has `needsOpen: true` and `summary: null`; with a good summary has `needsOpen: false` and the counts;
    a summary result that is not ok counts as no summary; both Map and object work; hostile input → `[]`.
- [ ] **Step 2: Run** the test file. Expected: new tests fail.
- [ ] **Step 3: Implement** the three functions.
- [ ] **Step 4: Run** the test file, then the whole suite with `npm test`. Expected: all pass, none broken.

### Finish

- [ ] Commit `assets/js/pid-projects.js`, `tests/pid-projects.test.js`, this plan; push the branch; open a PR titled "Projects, slice 1: the tested helper module". It changes nothing visible, so no relock is needed.
