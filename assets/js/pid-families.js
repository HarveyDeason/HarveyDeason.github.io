// assets/js/pid-families.js
// Which drawings belong to which family (the Sheets list, the family cards, the clash check). Pure: no DOM; holds no data.
//
// A family is a name and a list of patterns:
//   "SP50-SP60"  a range: the drawing starts with the letters, then a number from 50 to 60
//   anything else  matches a drawing whose name contains it, in any case
// This is the page's original rule, exactly, made fast: names are upper-cased once, each range's regular expression is built once,
// and a whole pass (every family, every drawing) is worked out once as an index, not again for each drawing asked about.

const RANGE = /^([A-Z]+)(\d+)-(?:[A-Z]+)?(\d+)$/;
const arr = x => (Array.isArray(x) ? x : []);
const text = x => (typeof x === 'string' ? x : '');

function prepare(names) {
  const list = arr(names).filter(n => typeof n === 'string');
  return { list, upper: list.map(n => n.toUpperCase()) };
}

function expand(patterns, prepared) {
  const matched = new Set();
  const { list, upper } = prepared;
  const ranges = new Map();   // prefix -> its regular expression, built once
  for (const raw of arr(patterns)) {
    const pat = text(raw).trim().toUpperCase();
    if (!pat) continue;
    const r = RANGE.exec(pat);
    if (r) {
      const from = parseInt(r[2]), to = parseInt(r[3]);
      let re = ranges.get(r[1]);
      if (!re) { re = new RegExp('^' + r[1] + '(\\d+)'); ranges.set(r[1], re); }
      for (let i = 0; i < upper.length; i++) {
        const m = re.exec(upper[i]);
        if (m) { const n = parseInt(m[1]); if (n >= from && n <= to) matched.add(list[i]); }
      }
      continue;
    }
    for (let i = 0; i < upper.length; i++) if (upper[i].includes(pat)) matched.add(list[i]);
  }
  return matched;
}

/** The drawing names a list of patterns matches, as a Set. */
export function expandPatterns(patterns, names) {
  try { return expand(patterns, prepare(names)); } catch { return new Set(); }
}

/**
 * One pass over every family: { members: Map(familyId -> Set of every drawing it matches), owner: Map(drawing -> familyId of the first
 * family that claims it) }. A drawing no family matches has no owner.
 */
export function familyIndex(families, names) {
  const members = new Map(), owner = new Map();
  try {
    const prepared = prepare(names);
    for (const fam of arr(families)) {
      if (!fam || typeof fam !== 'object') continue;
      const set = expand(fam.patterns, prepared);
      members.set(fam.id, set);
      for (const d of set) if (!owner.has(d)) owner.set(d, fam.id);
    }
  } catch { /* what was worked out stands */ }
  return { members, owner };
}

/**
 * The ids (as strings) of the families set to find clashes inside them: a family with `checkClashes: true`. A project's drawings do not
 * repeat tags, so a repeat inside that family is a real clash; a standard design's drawings do, so by default it is expected.
 */
export function checkedFamilies(families) {
  const out = new Set();
  try { for (const f of arr(families)) if (f && typeof f === 'object' && f.checkClashes === true && f.id != null) out.add(String(f.id)); } catch { /* what was found stands */ }
  return out;
}

/**
 * Is a tag found on several drawings a real clash? famIds: the family id of each drawing it is on (null for a drawing in no family);
 * checked: the family ids that find clashes inside them (a Set, or an array of ids). More than one drawing is needed. Drawings of
 * one family are a clash only when that family is checked; drawings of different families, or of none, always are.
 */
export function isRealClash(famIds, checked) {
  try {
    const ids = arr(famIds);
    if (ids.length < 2) return false;
    const first = ids[0];
    if (first == null || !ids.every(f => f === first)) return true;
    const set = checked instanceof Set ? checked : new Set(arr(checked).map(String));
    return set.has(String(first));
  } catch { return false; }
}

const LIST_MAX = 8;   // drawings named in an explanation; the rest are counted
const join = (names, max) => (names.length > max ? names.slice(0, max).join(', ') + ' and ' + (names.length - max) + ' more' : names.join(', '));

/**
 * Why a tag repeated on the register is, or is not, a clash, in words for a tooltip: { real, text }. entries: one per place the tag is
 * registered, { drawing, famId (null for no family), famName }. checked: the family ids that find clashes inside them (as for
 * isRealClash, which decides `real`). The text lists the drawings with their families, then the reason. Never throws.
 */
export function explainClash(tag, entries, checked) {
  try {
    const list = arr(entries).filter(e => e && typeof e === 'object' && typeof e.drawing === 'string');
    const famIds = list.map(e => (e.famId == null ? null : e.famId));
    const real = isRealClash(famIds, checked);
    const t = typeof tag === 'string' ? tag : '';
    const drawings = [];
    for (const e of list) if (!drawings.some(d => d.drawing === e.drawing)) drawings.push(e);
    const label = e => e.drawing + ' (' + (e.famId == null ? 'no family' : 'family ' + (e.famName || String(e.famId))) + ')';
    const lines = [];
    if (drawings.length === 1) lines.push(t + ' is registered ' + list.length + ' times on ' + label(drawings[0]) + '.');
    else {
      lines.push(t + ' is on ' + drawings.length + ' drawings:');
      for (const e of drawings.slice(0, LIST_MAX)) lines.push('• ' + label(e));
      if (drawings.length > LIST_MAX) lines.push('…and ' + (drawings.length - LIST_MAX) + ' more');
    }
    lines.push('');
    const ids = [...new Set(famIds.map(f => (f == null ? '' : String(f))))];
    const noFamily = drawings.filter(e => e.famId == null).map(e => e.drawing);
    const names = [...new Set(drawings.filter(e => e.famId != null).map(e => e.famName || String(e.famId)))];
    if (list.length < 2) lines.push('Registered once: not a clash.');
    else if (drawings.length === 1 && real) lines.push('A clash: it appears more than once on the same drawing.');
    else if (!real) lines.push('Not a clash: all in family "' + (names[0] || '') + '", where a repeated tag is expected (a standard product reuses its tags).');
    else if (ids.length === 1 && noFamily.length === 0) lines.push('A clash: family "' + (names[0] || '') + '" is set to report repeated tags as clashes. Untick it on the Families tab to expect repeats there.');
    else if (noFamily.length) lines.push('A clash: ' + join(noFamily, 3) + (noFamily.length === 1 ? ' is' : ' are') + ' in no family. A repeat is expected only inside one family.');
    else lines.push('A clash: in different families (' + join(names, 4) + '). A repeat is expected only inside one family.');
    return { real, text: lines.join('\n') };
  } catch { return { real: false, text: '' }; }
}
