// assets/js/pid-tag-symbols.js
// Tags that mark a symbol. A tag on a drawing marks an asset, and an asset is drawn: a valve, a pump, a bubble round an instrument. Text that
// reads like a tag but marks nothing is not a tag: a pipe line number, a row of a table, a tag named in a note, or a valve of another
// sheet named at a page connector. Left in the register, such a mention is a false clash against the valve it names.
//
// A place a tag is written marks something when:
//  - it is not inside a box much longer than wide holding writing (a page connector, a table cell), and
//  - it is not part of a sentence (the same text item holds other words: a note), and
//  - a drawn shape lies beside it, within the symbol check's search radius. A family drawn to suit (a tank, a kiosk) or with no symbol in
//    the legend is exempt from this last test only: its outline is plain lines, so no shape is to be found.
// A tag is kept when any one of its places marks something. A tag whose text cannot be placed on the page is kept (it cannot be judged),
// and a sheet read as no shapes at all (no vector drawing), or with no library, drops nothing.
//
// Pure: no DOM, no files. It reads the same ink and text the symbol check does, with the same splitter and the same search radius.
import { prepareSymbols, expectedFamily, shapeBand, tagPlaces, CHECK_DEFAULTS } from './pid-symbol-check.js';
import { sheetShapes } from './pid-sheet-read.js';
import { textWords } from './pid-symbols.js';

const arr = x => (Array.isArray(x) ? x : []);
const isNum = x => typeof x === 'number' && Number.isFinite(x);
const IDENTITY = [1, 0, 0, 1, 0, 0];
const isMatrix = m => Array.isArray(m) && m.length === 6 && m.every(isNum);
const gap = (a, b) => Math.hypot(Math.max(0, a[0] - b[2], b[0] - a[2]), Math.max(0, a[1] - b[3], b[1] - a[3]));
const centreIn = (box, b, grow = 0.5) => { const cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2; return cx >= b[0] - grow && cx <= b[2] + grow && cy >= b[1] - grow && cy <= b[3] + grow; };
const SENTENCE_WORDS = 2;   // other words of three letters or more in the same text item make a sentence

export const NO_SYMBOL = 'No symbol drawn beside it: it reads as a line number or a note, not an asset tag.';
export const IN_LABEL = 'Written inside a page connector or a box, so it marks no symbol (a mention of a tag, not the tag).';
export const IN_SENTENCE = 'Part of a sentence (a note), so it marks no symbol (a mention of a tag, not the tag).';

// Is the box written inside a long thin box (a page connector, a table cell)? Seen from the ink: a horizontal edge above and one below it,
// close together, with a vertical edge closing the box at one end, the whole box at least BOX_ASPECT times longer than tall. A tag set
// between two pipes has no end edge, and a tag inside a bubble is in a ring, so neither is taken for one.
const BOX_ASPECT = 3, BOX_TALL = 32, BOX_LONG = 260, EDGE_TOL = 0.4;
function inLongBox(box, segs) {
  const cx = (box[0] + box[2]) / 2, cy = (box[1] + box[3]) / 2;
  const horiz = [], vert = [];
  for (const q of segs) {
    if (!Array.isArray(q) || !q.slice(0, 4).every(isNum)) continue;
    const dx = Math.abs(q[2] - q[0]), dy = Math.abs(q[3] - q[1]);
    if (dy <= EDGE_TOL && dx >= 4) horiz.push({ y: (q[1] + q[3]) / 2, a: Math.min(q[0], q[2]), b: Math.max(q[0], q[2]) });
    else if (dx <= EDGE_TOL && dy >= 4) vert.push({ x: (q[0] + q[2]) / 2, a: Math.min(q[1], q[3]), b: Math.max(q[1], q[3]) });
  }
  const covers = (e, v) => e.a - 0.5 <= v && e.b + 0.5 >= v;
  let top = null, bottom = null;
  for (const e of horiz) {
    if (!covers(e, cx)) continue;
    if (e.y <= cy && (!top || e.y > top.y)) top = e;
    if (e.y >= cy && (!bottom || e.y < bottom.y)) bottom = e;
  }
  if (!top || !bottom || bottom.y - top.y > BOX_TALL || bottom.y - top.y < 1) return false;
  const h = bottom.y - top.y;
  // A vertical edge spanning the box's height, on each side the nearest one: the box is as far as the nearer end, and as far as the other if it has one.
  const spans = e => e.a <= top.y + 1 && e.b >= bottom.y - 1;
  let left = null, right = null;
  for (const e of vert) {
    if (!spans(e)) continue;
    if (e.x <= cx && (!left || e.x > left.x)) left = e;
    if (e.x >= cx && (!right || e.x < right.x)) right = e;
  }
  const ends = [left, right].filter(Boolean);
  if (!ends.length) return false;
  // Its length: from the left edge (or the top edge's own start) to the right edge (or the edge's end), as drawn.
  const x0 = left ? left.x : Math.max(top.a, bottom.a), x1 = right ? right.x : Math.min(top.b, bottom.b);
  const w = x1 - x0;
  return w <= BOX_LONG && w >= BOX_ASPECT * h;
}

// The text items that hold this tag among other words, as boxes: a tag named in a note.
function sentenceBoxes(items, tag, vt) {
  const parts = tag.trim().toUpperCase().split('-').map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp('(?<![A-Z0-9])' + parts.join('[\\s\\-‐-―]{0,3}') + '(?![A-Z0-9])', 'g');
  const out = [];
  for (const it of items) {
    if (!it || typeof it !== 'object' || typeof it.str !== 'string') continue;
    const up = it.str.toUpperCase();
    if (!re.test(up)) { re.lastIndex = 0; continue; }
    re.lastIndex = 0;
    const others = (up.replace(re, ' ').match(/[A-Z]{3,}/g) || []).length;
    if (others < SENTENCE_WORDS) continue;
    const w = textWords([it], vt)[0];
    if (w) out.push([w.x, w.y, w.x + w.w, w.y + w.h]);
  }
  return out;
}

/**
 * input: { paths, textItems, viewportTransform, tags: [{ tag, fc }], pageSize, library, lookups, options }, as the symbol check takes them.
 * Returns { kept: [tag, ...], dropped: [{ tag, why }], skipped: '' }. `skipped` says why nothing was held to the rule (no library, or no
 * shapes read); then every tag is kept. Never throws: whatever goes wrong, every tag is kept.
 */
export function splitTagsBySymbol(input) {
  const inp = input && typeof input === 'object' ? input : {};
  const tags = arr(inp.tags).filter(t => t && typeof t === 'object' && typeof t.tag === 'string' && t.tag.trim());
  const all = [...new Set(tags.map(t => t.tag))];
  const keepAll = skipped => ({ kept: all, dropped: [], skipped });
  try {
    const library = inp.library && typeof inp.library === 'object' ? inp.library : null;
    if (!library) return keepAll('No symbol library, so tags were not held to marking a symbol.');
    const options = inp.options && typeof inp.options === 'object' ? inp.options : undefined;
    const prepared = prepareSymbols(library, options);
    const band = shapeBand(prepared, options);
    if (!band) return keepAll('The library has no symbol to size the sheet\'s shapes by.');
    const vt = isMatrix(inp.viewportTransform) ? inp.viewportTransform : IDENTITY;
    const items = arr(inp.textItems);
    const writing = textWords(items, vt).map(w => [w.x, w.y, w.x + w.w, w.y + w.h]);
    const split = sheetShapes(arr(inp.paths), { ...band, writing, page: Array.isArray(inp.pageSize) && inp.pageSize.length === 2 ? inp.pageSize : null });
    const box4 = b => Array.isArray(b) && b.length === 4 && b.every(isNum);
    const shapes = arr(split && split.shapes).filter(s => s && box4(s.box));
    const segs = arr(split && split.segments);
    if (!shapes.length) return keepAll('No shapes were read on the sheet, so tags were not held to marking a symbol.');
    const radius = options && isNum(options.radius) ? options.radius : CHECK_DEFAULTS.radius;
    const places = new Map(tagPlaces(items, tags, vt).map(p => [p.tag, p.places]));
    const kept = [], dropped = [], seen = new Set();
    for (const t of tags) {
      if (seen.has(t.tag)) continue;
      seen.add(t.tag);
      const spots = arr(places.get(t.tag));
      if (!spots.length) { kept.push(t.tag); continue; }
      const family = expectedFamily(t.fc, library, inp.lookups, prepared);
      const exempt = !family || family.mode === 'skip';
      const sentences = sentenceBoxes(items, t.tag, vt);
      // Each place: why it marks nothing, or '' when it marks something.
      const why = spots.map(pl => {
        if (inLongBox(pl.box, segs)) return IN_LABEL;
        if (sentences.some(b => centreIn(pl.box, b))) return IN_SENTENCE;
        if (!exempt && !shapes.some(s => gap(pl.box, s.box) <= radius)) return NO_SYMBOL;
        return '';
      });
      if (why.some(w => w === '')) kept.push(t.tag);
      else dropped.push({ tag: t.tag, why: why.find(w => w === IN_LABEL) || why.find(w => w === IN_SENTENCE) || NO_SYMBOL });
    }
    return { kept, dropped, skipped: '' };
  } catch {
    return keepAll('The sheet could not be read for symbols, so every tag was kept.');
  }
}
