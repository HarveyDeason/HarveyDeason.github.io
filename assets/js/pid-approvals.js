// assets/js/pid-approvals.js
// Accepting a mark: a flagged mark the user has looked at and decided is fine (a contractor's variant, a drawn-to-suit detail). The acceptance says
// what was accepted (the mark's shape fingerprint, or a tag and the kind of verdict it got), for how wide a scope (one revision, one drawing across its
// revisions, or the whole project), by whom, when and why. Applying approvals turns the matching flagged marks of a check result into "accepted", on a
// copy, so the check itself is never altered. The page keeps the list in the project's folder (approvals.json).
//
// Pure: no DOM, no files, never throws.
export const FORMAT = 1;
export const SCOPES = ['revision', 'drawing', 'project'];
const TAG_KINDS = ['look', 'exception', 'off-size', 'wrong-family'];   // the tag verdicts that flag something
const SHAPE_VERDICTS = ['not-standard', 'not-identified'];

const isObj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const str = x => (typeof x === 'string' ? x : '');
const cut = (x, n) => str(x).trim().slice(0, n).trim();

/**
 * One acceptance: { id, scope, drawing, rev, kind: 'shape' | 'tag', sig, tag, vkind, name, was, by, at, reason }, or null when it could not be matched
 * again (no scope, no fingerprint, no tag, a tag verdict that flags nothing). The id is the same for the same thing accepted at the same scope, so
 * accepting again replaces. A project-wide acceptance names no drawing; a drawing-wide one names no revision.
 */
export function makeApproval(o) {
  if (!isObj(o) || !SCOPES.includes(o.scope)) return null;
  const kind = o.kind === 'shape' || o.kind === 'tag' ? o.kind : '';
  if (!kind) return null;
  const sig = kind === 'shape' ? str(o.sig) : '', tag = kind === 'tag' ? str(o.tag) : '', vkind = kind === 'tag' ? str(o.vkind) : '';
  if (kind === 'shape' && !sig) return null;
  if (kind === 'tag' && (!tag || !TAG_KINDS.includes(vkind))) return null;
  const drawing = o.scope === 'project' ? '' : str(o.drawing);
  if (o.scope !== 'project' && !drawing) return null;
  const rev = o.scope === 'revision' ? str(o.rev) : '';
  const id = ['a', o.scope, drawing, rev, kind, kind === 'shape' ? sig : tag + '|' + vkind].join('|');
  return { id, scope: o.scope, drawing, rev, kind, sig, tag, vkind, name: cut(o.name, 120), was: cut(o.was, 40), by: cut(o.by, 60), at: str(o.at), reason: cut(o.reason, 200) };
}

/** The text of approvals.json -> { ok: true, projectId, approvals } | { ok: false, reason: 'missing' | 'unreadable' | 'invalid' | 'newer' }. Broken entries are dropped. */
export function parseApprovals(text) {
  if (text == null) return { ok: false, reason: 'missing' };
  if (typeof text !== 'string') return { ok: false, reason: 'unreadable' };
  let o;
  try { o = JSON.parse(text); } catch { return { ok: false, reason: 'unreadable' }; }
  if (!isObj(o)) return { ok: false, reason: 'invalid' };
  if (Number.isInteger(o.format) && o.format > FORMAT) return { ok: false, reason: 'newer' };
  const approvals = (Array.isArray(o.approvals) ? o.approvals : []).map(makeApproval).filter(Boolean);
  return { ok: true, projectId: str(o.projectId), approvals };
}

/** The text to save: the list, oldest first. */
export function serializeApprovals(projectId, list) {
  const approvals = (Array.isArray(list) ? list : []).filter(isObj).slice().sort((a, b) => str(a.at).localeCompare(str(b.at)));
  return JSON.stringify({ format: FORMAT, projectId: str(projectId), approvals }, null, 1);
}

/** The list with this acceptance in it (replacing the same one); the list given is not changed. */
export function addApproval(list, a) {
  const base = Array.isArray(list) ? list : [];
  if (!isObj(a) || !str(a.id)) return base.slice();
  return base.filter(x => !isObj(x) || x.id !== a.id).concat([a]);
}
/** The list without this acceptance (undo); the list given is not changed. */
export function removeApproval(list, id) {
  return (Array.isArray(list) ? list : []).filter(x => !isObj(x) || x.id !== id);
}

const RANK = { revision: 0, drawing: 1, project: 2 };
/**
 * A check result with the accepted marks marked: each flagged shape or tag verdict that an acceptance covers becomes { ...it, verdict: 'accepted',
 * was: <what it was>, acceptedBy: { id, scope, by, at, reason } }. ctx = { drawing, rev } is the sheet the result is for: a revision acceptance
 * covers that revision only, a drawing acceptance that drawing, a project acceptance every sheet. Where several cover one mark the narrowest is shown.
 * -> { result, accepted: how many }; with nothing to apply, the very same result.
 */
export function applyApprovals(result, approvals, ctx) {
  const none = { result, accepted: 0 };
  try {
    if (!isObj(result) || !Array.isArray(approvals) || !approvals.length || !isObj(ctx)) return none;
    const drawing = str(ctx.drawing), rev = str(ctx.rev);
    const list = approvals.filter(isObj).slice().sort((a, b) => (RANK[a.scope] ?? 9) - (RANK[b.scope] ?? 9));
    const covers = a => a.scope === 'project' || (a.drawing === drawing && (a.scope === 'drawing' || a.rev === rev));
    const info = a => ({ id: a.id, scope: a.scope, by: str(a.by), at: str(a.at), reason: str(a.reason) });
    let n = 0;
    const shapes = Array.isArray(result.shapes) ? result.shapes.map(s => {
      if (!isObj(s) || !SHAPE_VERDICTS.includes(s.verdict) || !str(s.sig)) return s;
      const a = list.find(x => x.kind === 'shape' && x.sig === s.sig && covers(x));
      if (!a) return s;
      n++;
      return { ...s, verdict: 'accepted', was: s.verdict, acceptedBy: info(a) };
    }) : result.shapes;
    const verdicts = Array.isArray(result.verdicts) ? result.verdicts.map(v => {
      if (!isObj(v) || !TAG_KINDS.includes(v.verdict) || !str(v.tag)) return v;
      const a = list.find(x => x.kind === 'tag' && x.tag === v.tag && x.vkind === v.verdict && covers(x));
      if (!a) return v;
      n++;
      return { ...v, verdict: 'accepted', was: v.verdict, acceptedBy: info(a) };
    }) : result.verdicts;
    return n ? { result: { ...result, shapes, verdicts }, accepted: n } : none;
  } catch {
    return none;
  }
}

/** The scope in words. */
export function scopeLabel(a) {
  const s = isObj(a) ? a.scope : '';
  return s === 'revision' ? 'this revision' : s === 'drawing' ? 'this drawing' : s === 'project' ? 'this project' : '';
}
