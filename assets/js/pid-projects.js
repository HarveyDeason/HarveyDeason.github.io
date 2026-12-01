// assets/js/pid-projects.js
// Projects for the P&ID tag register: every rule about them in one tested place. A project is a complete, separate register (its own folder);
// the folder the user connects holds several. This module only decides: it reads plain data the page hands in (never a folder handle) and
// never touches a file, so a mistake here cannot write into the wrong folder. Two guards keep projects apart: checkProjectId (a register on
// disk must carry the id of the project being opened) and saveGuard (a save started for one project must not land while another is open).
//
// Pure: no DOM, no files, never throws.
export const FORMAT = 1;

const isObj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const str = x => (typeof x === 'string' ? x : '');
const arr = x => (Array.isArray(x) ? x : []);
const CONTROL = /[\u0000-\u001f\u007f]/g;
const lower = s => s.toLowerCase();

// ── ids ──────────────────────────────────────────────────────────────────────
/** A new random id: the prefix, a hyphen and 16 hex characters. `rand(n)` gives n random bytes (the browser's by default). */
export function newId(prefix = 'p', rand) {
  let bytes;
  try { bytes = rand ? Array.from(rand(8)) : Array.from(globalThis.crypto.getRandomValues(new Uint8Array(8))); } catch { bytes = []; }
  while (bytes.length < 8) bytes.push(Math.floor(Math.random() * 256));
  const p = /^[a-z]$/i.test(prefix) ? prefix : 'p';
  return p + '-' + bytes.slice(0, 8).map(b => (Number(b) & 255).toString(16).padStart(2, '0')).join('');
}

// ── names ────────────────────────────────────────────────────────────────────
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const FOLDER_MAX = 60;

/** A folder name for a project: safe on Windows, at most 60 characters, never empty, and different (ignoring case) from every name in `existing`. */
export function safeFolderName(name, existing = []) {
  let s = str(name).replace(CONTROL, '').replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim().replace(/^[. ]+|[. ]+$/g, '');
  if (s.length > FOLDER_MAX) s = s.slice(0, FOLDER_MAX).replace(/[. ]+$/g, '');
  if (!s) s = 'Project';
  if (RESERVED.test(s)) s += ' (project)';
  const taken = new Set(arr(existing).filter(x => typeof x === 'string').map(lower));
  if (!taken.has(lower(s))) return s;
  for (let n = 2; ; n++) {
    const suffix = ' (' + n + ')';
    const cand = s.slice(0, FOLDER_MAX - suffix.length).replace(/[. ]+$/g, '') + suffix;
    if (!taken.has(lower(cand))) return cand;
  }
}

/** Is this display name already used by one of `names`, ignoring case and surrounding spaces? */
export function isDuplicateName(name, names) {
  if (typeof name !== 'string') return false;
  const n = lower(name.trim());
  return !!n && arr(names).some(x => typeof x === 'string' && lower(x.trim()) === n);
}

const NAME_MAX = 80;
function cleanName(name) {
  return str(name).replace(CONTROL, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
}

// ── the files ────────────────────────────────────────────────────────────────
/** The contents of a new project.json. */
export function makeProject({ id, name, now } = {}) {
  return { format: FORMAT, id: str(id), name: str(name), createdAt: str(now), renamedAt: str(now) };
}
/** The contents of a new workspace.json. */
export function makeWorkspace({ id, name, now } = {}) {
  return { format: FORMAT, id: str(id), name: str(name), createdAt: str(now) };
}

// Reads the text of project.json / workspace.json: { ok: true, <value> } or { ok: false, reason: 'unreadable' | 'invalid' | 'newer' }.
function parseMarker(text, key, shape) {
  if (typeof text !== 'string') return { ok: false, reason: 'unreadable' };
  let o;
  try { o = JSON.parse(text); } catch { return { ok: false, reason: 'unreadable' }; }
  if (!isObj(o)) return { ok: false, reason: 'invalid' };
  if (Number.isInteger(o.format) && o.format > FORMAT) return { ok: false, reason: 'newer' };
  if (!Number.isInteger(o.format) || o.format < 1 || typeof o.id !== 'string' || !o.id || typeof o.name !== 'string' || !o.name) return { ok: false, reason: 'invalid' };
  return { ok: true, [key]: shape(o) };
}
/** project.json text -> { ok: true, project } | { ok: false, reason }. */
export function parseProject(text) {
  return parseMarker(text, 'project', o => ({ format: o.format, id: o.id, name: o.name, createdAt: str(o.createdAt), renamedAt: str(o.renamedAt) }));
}
/** workspace.json text -> { ok: true, workspace } | { ok: false, reason }. */
export function parseWorkspace(text) {
  return parseMarker(text, 'workspace', o => ({ format: o.format, id: o.id, name: o.name, createdAt: str(o.createdAt) }));
}

/** A renamed copy of a project: trimmed name (1 to 80 characters), the id and the rest kept. The original is not changed. */
export function renameProject(project, name, now) {
  if (!isObj(project) || typeof project.id !== 'string' || !project.id || typeof project.name !== 'string') return { ok: false, reason: 'invalid' };
  const clean = cleanName(name);
  if (!clean) return { ok: false, reason: 'empty' };
  return { ok: true, project: Object.assign({}, project, { name: clean, renamedAt: str(now) }) };
}

// ── what the connected folder is ─────────────────────────────────────────────
const asResult = x => (isObj(x) && typeof x.ok === 'boolean' ? x : null);
const byFolder = (a, b) => (a.root === b.root ? (lower(a.folder) < lower(b.folder) ? -1 : lower(a.folder) > lower(b.folder) ? 1 : a.folder < b.folder ? -1 : a.folder > b.folder ? 1 : 0) : a.root ? -1 : 1);

/**
 * What the connected folder is, from facts the page gathered:
 *   { hasWorkspaceJson, hasRegisterHere, hasHubDataHere, projectHere: parseProject result | null,
 *     subfolders: [{ name, hasRegister, project: parseProject result | null }] }
 * -> { kind: 'workspace' | 'single' | 'empty',
 *      projects: [{ folder, id, name, root }]   ('' is the connected folder itself; the root project comes first, then by folder name),
 *      unmarked: [folder names holding a register but no project.json, to offer for adoption],
 *      unmarkedRoot: a register beside hub-data.json with no project.json (the combined layout, to offer for adoption),
 *      refused: [{ folder, reason }]  (a project.json that is unreadable, invalid or from a newer version),
 *      duplicateIds: [ids found on more than one project, such as a copied folder] }
 * A register folder with no hub-data.json and no markers is 'single': it works as it does today.
 */
export function classifyFolder(facts) {
  const f = isObj(facts) ? facts : {};
  const hasWs = f.hasWorkspaceJson === true, hasReg = f.hasRegisterHere === true, hasHub = f.hasHubDataHere === true;
  const here = asResult(f.projectHere);
  const projects = [], refused = [], unmarkedAll = [];
  const take = (folder, res, root) => {
    if (!res) return;
    if (res.ok && isObj(res.project)) projects.push({ folder, id: res.project.id, name: res.project.name, root });
    else refused.push({ folder, reason: str(res.reason) || 'invalid', root });
  };
  take('', here, true);
  for (const s of arr(f.subfolders)) {
    if (!isObj(s) || typeof s.name !== 'string' || !s.name) continue;
    const res = asResult(s.project);
    if (res) take(s.name, res, false);
    else if (s.hasRegister === true) unmarkedAll.push(s.name);
  }
  projects.sort(byFolder); refused.sort(byFolder);
  const markers = projects.length > 0 || refused.length > 0;
  const single = hasReg && !hasHub && !hasWs && !markers;
  const unmarked = single ? [] : unmarkedAll.slice().sort((a, b) => (lower(a) < lower(b) ? -1 : lower(a) > lower(b) ? 1 : 0));
  const unmarkedRoot = hasReg && hasHub && !here;
  const kind = single ? 'single' : (hasWs || hasHub || markers || unmarked.length || unmarkedRoot) ? 'workspace' : 'empty';
  const seen = new Set(), dup = new Set();
  for (const p of projects) { if (seen.has(p.id)) dup.add(p.id); seen.add(p.id); }
  return {
    kind,
    projects: projects.map(p => ({ folder: p.folder, id: p.id, name: p.name, root: p.root })),
    unmarked, unmarkedRoot,
    refused: refused.map(r => ({ folder: r.folder, reason: r.reason })),
    duplicateIds: [...dup],
  };
}

// ── the two guards ───────────────────────────────────────────────────────────
const idOf = x => (typeof x === 'string' ? x : '');

/**
 * May the register on disk (carrying `onDisk`) be read into, or written for, the project `expected`? The same id: yes. No id on disk
 * (an older tool saved it and dropped the stamp): yes, and `restamp` says to put the id back. A different id: never.
 */
export function checkProjectId(expected, onDisk) {
  const e = idOf(expected), d = idOf(onDisk);
  if (!d) return e ? { ok: true, restamp: true } : { ok: true };
  return d === e ? { ok: true } : { ok: false, reason: 'other-project' };
}

/**
 * May this save write? `startedFor` is the project it began for, `current` the project open now, `onDisk` the id on the register about to be
 * replaced. A save begun for another project than the current one is refused whatever is on disk ('switched'); then the disk is checked as
 * for checkProjectId. Anything that is not both ids given is refused.
 */
export function saveGuard(a) {
  if (!isObj(a) || !('startedFor' in a) || !('current' in a)) return { ok: false, reason: 'switched' };
  if (idOf(a.startedFor) !== idOf(a.current)) return { ok: false, reason: 'switched' };
  return checkProjectId(a.current, a.onDisk);
}

// ── summaries and the portfolio ──────────────────────────────────────────────
const count = n => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
const BY_MAX = 60;

/** The contents of summary.json, written when a project saves; null without a project id. Counts are whole and not negative. */
export function summaryFrom(x) {
  if (!isObj(x) || typeof x.projectId !== 'string' || !x.projectId) return null;
  return {
    format: FORMAT, projectId: x.projectId, savedAt: str(x.savedAt), savedBy: str(x.savedBy).trim().slice(0, BY_MAX),
    drawings: count(x.drawings), tags: count(x.tags), clashes: count(x.clashes), review: count(x.review),
    sheetsChecked: count(x.sheetsChecked), sheetsTotal: count(x.sheetsTotal), redShapes: count(x.redShapes),
    checkedAt: str(x.checkedAt),
  };
}

/** summary.json text, read for project `projectId` -> { ok: true, summary } | { ok: false, reason: 'missing' | 'unreadable' | 'invalid' | 'newer' | 'other-project' }. */
export function parseSummary(text, projectId) {
  if (text == null) return { ok: false, reason: 'missing' };
  if (typeof text !== 'string') return { ok: false, reason: 'unreadable' };
  let o;
  try { o = JSON.parse(text); } catch { return { ok: false, reason: 'unreadable' }; }
  if (!isObj(o)) return { ok: false, reason: 'invalid' };
  if (Number.isInteger(o.format) && o.format > FORMAT) return { ok: false, reason: 'newer' };
  if (!Number.isInteger(o.format) || o.format < 1 || typeof o.projectId !== 'string' || !o.projectId) return { ok: false, reason: 'invalid' };
  if (o.projectId !== projectId) return { ok: false, reason: 'other-project' };
  return { ok: true, summary: summaryFrom(o) };
}

/**
 * The rows of the start screen: one per project, ordered by name (ignoring case, then folder), with its summary or, when it has none that can
 * be used, `needsOpen`. `summaries` maps a project id to a parseSummary result (a Map or a plain object).
 */
export function portfolioRows(projects, summaries) {
  const get = id => {
    try {
      if (summaries instanceof Map) return summaries.get(id);
      if (isObj(summaries) && Object.prototype.hasOwnProperty.call(summaries, id)) return summaries[id];
    } catch { /* no summary */ }
    return undefined;
  };
  const rows = [];
  for (const p of arr(projects)) {
    if (!isObj(p) || typeof p.id !== 'string' || !p.id) continue;
    const r = get(p.id), summary = r && r.ok === true && isObj(r.summary) ? r.summary : null;
    rows.push({ id: p.id, folder: str(p.folder), name: str(p.name) || str(p.folder), root: p.root === true, summary, needsOpen: !summary });
  }
  rows.sort((a, b) => (lower(a.name) < lower(b.name) ? -1 : lower(a.name) > lower(b.name) ? 1 : lower(a.folder) < lower(b.folder) ? -1 : lower(a.folder) > lower(b.folder) ? 1 : 0));
  return rows;
}

// ── what the page needs when it opens and switches ───────────────────────────
/** Which project to open on connect: the last one used here if it is still there, the only one, otherwise the user picks. */
export function chooseProject(projects, lastId) {
  const list = arr(projects).filter(p => isObj(p) && typeof p.id === 'string' && p.id);
  if (!list.length) return { open: null, why: 'none' };
  const last = typeof lastId === 'string' && lastId ? list.find(p => p.id === lastId) : null;
  if (last) return { open: last, why: 'last' };
  if (list.length === 1) return { open: list[0], why: 'only' };
  return { open: null, why: 'pick' };
}

/** The browser-storage key under which the last project opened in a workspace is remembered (per person, never in the shared folder). */
export function lastProjectKey(workspaceId, folderName) {
  return 'pidLastProject:' + (typeof workspaceId === 'string' && workspaceId ? workspaceId : 'folder:' + str(folderName));
}

/** Who the data in memory belongs to: a project, or 'legacy' (a register with no project). */
export function memoryOwner(projectId) {
  return typeof projectId === 'string' && projectId ? 'p:' + projectId : 'legacy';
}
/**
 * Must memory be wiped before connecting to `token`? When it belongs to someone else: another project, or a plain register and now a project
 * (or the reverse). Two plain registers are told apart by `sameFolder`, the page's answer to "is this the folder the memory came from?":
 * false means a different folder, so wipe; true or not known means the same, so merge as always. Memory that belongs to no folder yet
 * (sheets imported before connecting) is kept.
 */
export function needsReset(owner, token, sameFolder) {
  if (typeof owner !== 'string' || owner === '') return false;
  if (owner !== token) return true;
  return owner === 'legacy' && sameFolder === false;
}

/** A copy of a register's state carrying the project id (the same state back when there is no id). */
export function stampRegister(state, projectId) {
  if (!isObj(state) || typeof projectId !== 'string' || !projectId) return state;
  return Object.assign({}, state, { projectId });
}
/** Must the next save be written even if nothing else changed, to put the project id on the register? */
export function needsStamp(projectId, onDiskId) {
  return typeof projectId === 'string' && projectId !== '' && (typeof onDiskId !== 'string' || onDiskId === '');
}

// ── starting a new project from another ──────────────────────────────────────
/**
 * Copies of families for a new project: new ids (so comments on a family in one project never show on another's), the same name, patterns
 * and clash setting, stamped `now`. Entries without a name are dropped. The source is not changed and the copies share nothing with it.
 */
export function freshFamilies(families, newId, now) {
  const out = [], used = new Set();
  for (const f of arr(families)) {
    if (!isObj(f)) continue;
    const name = str(f.name).trim();
    if (!name) continue;
    let id = '';
    try { id = str(typeof newId === 'function' ? newId() : ''); } catch { id = ''; }
    if (!id || used.has(id)) id = 'f' + (used.size + 1) + '-' + Math.random().toString(36).slice(2, 8);
    used.add(id);
    out.push({ id, name, patterns: arr(f.patterns).filter(p => typeof p === 'string'), checkClashes: f.checkClashes === true, updatedAt: str(now) });
  }
  return out;
}

/** The first register.json of a new project: empty, carrying the project id and the families to start with. Null without a project id. */
export function starterRegister(x) {
  if (!isObj(x) || typeof x.projectId !== 'string' || !x.projectId) return null;
  return { version: 1, savedAt: str(x.now), projectId: x.projectId, drawings: {}, tags: [], revHistory: {}, deletions: {}, famDeletions: {}, families: arr(x.families) };
}

/** What "use the symbol library and standards from another project" copies: these files and the files inside these folders. Never backups or the archive. */
export const COPY_LIBRARY = { files: ['symbol-library.json', 'standard-pack.json'], dirs: ['standards', 'libraries'] };

/** Is this a plain file or folder name, safe to copy by (no path parts)? */
export function isSafeEntryName(name) {
  return typeof name === 'string' && name !== '' && name !== '.' && name !== '..' && !/[\\/:]/.test(name);
}

// ── deleting a project, and adopting a register that already carries an id ───
/**
 * May this project be deleted from the list in the connected folder? The open project never. A project in a folder of its own is deleted by
 * removing that folder (mode 'folder'); the project that IS the connected folder only has its marker removed (mode 'marker'), since the
 * folder holds everything else. A folder name that could reach outside the connected folder is refused ('unsafe').
 */
export function canDeleteProject(project, openId) {
  if (!isObj(project) || typeof project.id !== 'string' || !project.id) return { ok: false, reason: 'unknown' };
  if (typeof openId === 'string' && openId && project.id === openId) return { ok: false, reason: 'open' };
  if (project.root === true) return { ok: true, mode: 'marker' };
  if (!isSafeEntryName(project.folder)) return { ok: false, reason: 'unsafe' };
  return { ok: true, mode: 'folder' };
}

/** Has the name been typed back to confirm? Ignores case and surrounding spaces; an empty name never matches. */
export function confirmMatches(typed, name) {
  if (typeof typed !== 'string' || typeof name !== 'string') return false;
  const t = typed.trim().toLowerCase(), n = name.trim().toLowerCase();
  return n !== '' && t === n;
}

/** The project id a register.json (its text) already carries, or null. Adopting such a register keeps that id, so the stamp and the project agree. */
export function adoptedId(registerText) {
  if (typeof registerText !== 'string') return null;
  try {
    const o = JSON.parse(registerText);
    return isObj(o) && typeof o.projectId === 'string' && o.projectId ? o.projectId : null;
  } catch { return null; }
}

// ── how the start screen words things ────────────────────────────────────────
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
function partsOf(iso, timeZone) {
  if (typeof iso !== 'string' || !iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  try {
    const o = { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
    if (timeZone) o.timeZone = timeZone;
    const p = {};
    for (const x of new Intl.DateTimeFormat('en-GB', o).formatToParts(d)) p[x.type] = x.value;
    return p;
  } catch { return null; }
}
/** '28 Nov 2026, 14:05' in the time zone given (the viewer's own by default); '' when not a date. */
export function formatWhen(iso, timeZone) {
  const p = partsOf(iso, timeZone);
  return p ? p.day + ' ' + p.month + ' ' + p.year + ', ' + p.hour + ':' + p.minute : '';
}
/** When a project was last saved and by whom: '28 Nov 2026, 14:05 · Sam', just the date with no name, '' when never. */
export function savedLine(summary, timeZone) {
  if (!isObj(summary)) return '';
  const when = formatWhen(summary.savedAt, timeZone);
  if (!when) return '';
  const by = str(summary.savedBy).trim();
  return by ? when + ' · ' + by : when;
}
/** The last symbol check: '9 of 12 sheets · 4 red shapes · 28 Nov 2026'; '' when it has never been run. */
export function checkLine(summary, timeZone) {
  if (!isObj(summary)) return '';
  const p = partsOf(summary.checkedAt, timeZone);
  if (!p) return '';
  const checked = count(summary.sheetsChecked), total = count(summary.sheetsTotal), red = count(summary.redShapes);
  return checked + ' of ' + plural(total, 'sheet', 'sheets') + ' · ' + (red ? plural(red, 'red shape', 'red shapes') : 'no red shapes') + ' · ' + p.day + ' ' + p.month + ' ' + p.year;
}
/** The sheets checked and the red shapes found by a finished symbol report (its model); zero for anything unusable. */
export function reportTotals(model) {
  const m = isObj(model) ? model : {};
  const run = isObj(m.run) ? m.run : {};
  const red = arr(m.sheets).reduce((n, s) => n + (isObj(s) ? arr(s.redRows).length : 0), 0);
  return { sheetsChecked: count(run.checked), redShapes: red };
}
