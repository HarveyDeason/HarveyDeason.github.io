// assets/js/pid-sheet-check-store.js
// A symbol check kept with its sheet, in the project's own folder, so the boxes are there again when the folder is reconnected. This module only
// decides: the file's name, what a saved record holds, and whether a saved result is still good for the sheet as it is now. The page reads and writes
// the files. A result is shown again only for the same sheet (its bytes, hashed); one made under another standard, or another reading of the words
// or tags, is shown with a note that it is out of date.
//
// Pure: no DOM, no files, never throws.
export const FORMAT = 1;

const isObj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const str = x => (typeof x === 'string' ? x : '');
const isNum = x => typeof x === 'number' && Number.isFinite(x);
const count = x => (isNum(x) && x > 0 ? Math.floor(x) : 0);

/** The file for a sheet's saved check: the drawing and revision made safe as a name, in the form the archived PDF has, with .json. */
export function checkFileName(drawing, rev) {
  const safe = x => str(x).replace(/[\u0000-\u001f\\/:*?"<>|]/g, '-');
  return safe(drawing) + '_' + safe(rev) + '.json';
}

/**
 * What is saved for one finished check: { format, projectId, drawing, rev, savedAt, savedBy, pdfHash, stdKey, status, tagsKey, pages,
 * viewportTransform, pageSize, result }, or null when it should not be saved: the check hit its time limit, did not finish, or lacks what is
 * needed to draw its boxes again or to tell the sheet again (its hash).
 */
export function makeCheckRecord(o) {
  if (!isObj(o)) return null;
  const r = o.result, t = o.viewportTransform, s = o.pageSize;
  if (!str(o.drawing) || !str(o.pdfHash)) return null;
  if (!isObj(r) || r.ok !== true || r.timedOut) return null;
  if (!Array.isArray(t) || t.length !== 6 || !t.every(isNum) || !Array.isArray(s) || s.length !== 2 || !s.every(isNum)) return null;
  return { format: FORMAT, projectId: str(o.projectId), drawing: str(o.drawing), rev: str(o.rev), savedAt: str(o.savedAt), savedBy: str(o.savedBy),
    pdfHash: str(o.pdfHash), stdKey: str(o.stdKey), status: str(o.status), tagsKey: str(o.tagsKey), pages: count(o.pages), viewportTransform: t.slice(), pageSize: s.slice(), result: r };
}

/** The text of a saved check -> { ok: true, record } | { ok: false, reason: 'missing' | 'unreadable' | 'invalid' | 'newer' }. */
export function parseCheckRecord(text) {
  if (text == null) return { ok: false, reason: 'missing' };
  if (typeof text !== 'string') return { ok: false, reason: 'unreadable' };
  let o;
  try { o = JSON.parse(text); } catch { return { ok: false, reason: 'unreadable' }; }
  if (!isObj(o)) return { ok: false, reason: 'invalid' };
  if (Number.isInteger(o.format) && o.format > FORMAT) return { ok: false, reason: 'newer' };
  const record = makeCheckRecord(o);
  return record ? { ok: true, record } : { ok: false, reason: 'invalid' };
}

/**
 * Is a saved check good for the sheet as it is now? now = { projectId, pdfHash, stdKey, status, tagsKey, pages }.
 * { state: 'fresh', changed: [] }: the same sheet, standard, words and tags.
 * { state: 'stale', changed: ['standard' | 'words' | 'tags', ...] }: the same sheet, but one of those has changed since: shown with a note.
 * { state: 'other', changed: ['project' | 'sheet'] }: not this project's, or not this sheet (its bytes or pages differ): not shown.
 */
export function checkFreshness(record, now) {
  if (!isObj(record) || !isObj(now)) return { state: 'other', changed: [] };
  if (str(record.projectId) !== str(now.projectId)) return { state: 'other', changed: ['project'] };
  if (str(record.pdfHash) !== str(now.pdfHash) || count(record.pages) !== count(now.pages)) return { state: 'other', changed: ['sheet'] };
  const changed = [];
  if (str(record.stdKey) !== str(now.stdKey)) changed.push('standard');
  if (str(record.status) !== str(now.status)) changed.push('words');
  if (str(record.tagsKey) !== str(now.tagsKey)) changed.push('tags');
  return { state: changed.length ? 'stale' : 'fresh', changed };
}

/** The note under an out-of-date result, in words; '' when nothing changed. */
export function staleNote(changed) {
  const list = Array.isArray(changed) ? changed : [];
  const parts = [];
  if (list.includes('standard')) parts.push('against an earlier version of the standard');
  const items = [list.includes('words') ? 'how the words on the sheet are read' : '', list.includes('tags') ? 'the tags on it' : ''].filter(Boolean);
  if (items.length) parts.push('before a change to ' + items.join(' and '));
  return parts.length ? 'Checked ' + parts.join(' and ') + '. Run Check symbols again to bring it up to date.' : '';
}
