// assets/js/pid-tag-symbols.js
// Tags with symbols. A tag on a drawing belongs to an asset, and an asset is drawn: a valve, a pump, a bubble round an instrument. The
// text of a pipe line number, a row of an equipment table, or the writing at a page connector reads like a tag but has nothing drawn
// beside it. This sorts a sheet's tags into those with a drawn shape beside them and those without (not tags).
//
// A tag is held to this only when the legend can check its family. A tag of a family drawn to suit (a tank, a kiosk, a conveyor), or one
// with no symbol in the legend, is exempt: its outline is drawn as plain lines, so no shape is to be found beside it. A tag whose text
// cannot be found on the page is kept: it cannot be judged. A sheet read as no shapes at all (no vector drawing) drops nothing.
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

/** Why a tag with nothing drawn beside it is not a tag, in words. */
export const NO_SYMBOL = 'No symbol drawn beside it: it reads as a line number, a table row or a note, not an asset tag.';

/**
 * input: { paths, textItems, viewportTransform, tags: [{ tag, fc }], pageSize, library, lookups, options }, as the symbol check takes them.
 * Returns { kept: [tag, ...], notTags: [{ tag, why }], skipped: '' }. `skipped` says why nothing was held to the rule (no library, or
 * no shapes read); then every tag is kept. Never throws: whatever goes wrong, every tag is kept.
 */
export function splitTagsBySymbol(input) {
  const inp = input && typeof input === 'object' ? input : {};
  const tags = arr(inp.tags).filter(t => t && typeof t === 'object' && typeof t.tag === 'string' && t.tag.trim());
  const all = [...new Set(tags.map(t => t.tag))];
  const keepAll = skipped => ({ kept: all, notTags: [], skipped });
  try {
    const library = inp.library && typeof inp.library === 'object' ? inp.library : null;
    if (!library) return keepAll('No symbol library, so tags were not held to having a symbol beside them.');
    const options = inp.options && typeof inp.options === 'object' ? inp.options : undefined;
    const prepared = prepareSymbols(library, options);
    const band = shapeBand(prepared, options);
    if (!band) return keepAll('The library has no symbol to size the sheet\'s shapes by.');
    const vt = isMatrix(inp.viewportTransform) ? inp.viewportTransform : IDENTITY;
    const writing = textWords(arr(inp.textItems), vt).map(w => [w.x, w.y, w.x + w.w, w.y + w.h]);
    const split = sheetShapes(arr(inp.paths), { ...band, writing, page: Array.isArray(inp.pageSize) && inp.pageSize.length === 2 ? inp.pageSize : null });
    const shapes = arr(split && split.shapes).filter(s => s && Array.isArray(s.box) && s.box.length === 4 && s.box.every(isNum));
    if (!shapes.length) return keepAll('No shapes were read on the sheet, so tags were not held to having a symbol beside it.');
    const radius = options && isNum(options.radius) ? options.radius : CHECK_DEFAULTS.radius;
    const places = new Map(tagPlaces(arr(inp.textItems), tags, vt).map(p => [p.tag, p.places]));
    const kept = [], notTags = [], seen = new Set();
    for (const t of tags) {
      if (seen.has(t.tag)) continue;
      seen.add(t.tag);
      const family = expectedFamily(t.fc, library, inp.lookups, prepared);
      const spots = arr(places.get(t.tag));
      // Exempt: a family drawn to suit, or with no symbol in the legend; and a tag whose text has no place on the page.
      if (!family || family.mode === 'skip' || !spots.length) { kept.push(t.tag); continue; }
      const beside = spots.some(pl => shapes.some(s => gap(pl.box, s.box) <= radius));
      if (beside) kept.push(t.tag); else notTags.push({ tag: t.tag, why: NO_SYMBOL });
    }
    return { kept, notTags, skipped: '' };
  } catch {
    return keepAll('The sheet could not be read for symbols, so every tag was kept.');
  }
}
