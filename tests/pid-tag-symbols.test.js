// Tags with symbols (assets/js/pid-tag-symbols.js): a tag marks a symbol. Text that reads like a tag but marks nothing (a line number, a row of
// a table, a mention at a page connector, a tag named in a note) is not a tag: left in, a valve mentioned on another sheet would be a false
// clash. A tag is kept when any one place it is written marks something. Invented sheets only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitTagsBySymbol } from '../assets/js/pid-tag-symbols.js';
import { LIBRARY, LOOKUPS, SHEET, label, fixtureLine as line } from './fixtures/symbol-check-sheet.js';

const loop = pts => line(pts.flatMap((p, i) => [...p, ...pts[(i + 1) % pts.length]]));
const input = (extra = {}) => ({ paths: SHEET.paths, textItems: SHEET.textItems, viewportTransform: SHEET.viewportTransform, tags: SHEET.tags, pageSize: [500, 400], library: LIBRARY, lookups: LOOKUPS, ...extra });
// A tag of a checkable family (W: WIDGET) written where nothing is drawn.
const LOOSE = { tag: '21-W-9999', fc: 'W' };
const withLoose = (x = 380, y = 350, extra = {}) => input({ tags: [...SHEET.tags, LOOSE], textItems: [...SHEET.textItems, ...label(LOOSE.tag, x, y)], ...extra });
const text = (str, x, y) => ({ str, transform: [8, 0, 0, 8, x, y], width: str.length * 4.4, height: 8 });
const droppedTags = r => r.dropped.map(t => t.tag);

test('tags beside their symbols are kept; the sheet\'s own tags are all kept', () => {
  const r = splitTagsBySymbol(input());
  assert.deepEqual(r.dropped, [], JSON.stringify(r));
  assert.equal(r.kept.length, SHEET.tags.length);
  assert.equal(r.skipped, '');
});

test('a tag of a checkable family with nothing drawn beside it marks nothing, and the reason says so', () => {
  const r = splitTagsBySymbol(withLoose());
  assert.deepEqual(droppedTags(r), ['21-W-9999']);
  assert.ok(/no symbol/i.test(r.dropped[0].why), r.dropped[0].why);
  assert.equal(r.kept.length, SHEET.tags.length);
  assert.ok(!r.kept.includes('21-W-9999'));
});

test('beside means within the search radius of the tag: a shape 18 pt away keeps it, one far away does not', () => {
  const near = splitTagsBySymbol(withLoose(340, 120));
  assert.deepEqual(near.dropped, [], 'a tag 18 pt from a shape keeps it: ' + JSON.stringify(near.dropped));
  assert.deepEqual(droppedTags(splitTagsBySymbol(withLoose(440, 360))), ['21-W-9999']);
});

test('a tag in a family with no symbol in the legend, or drawn to suit, is kept with nothing drawn beside it', () => {
  const x = { tag: '21-X-7002', fc: 'X' };               // no symbol carries X
  const r = splitTagsBySymbol(input({ tags: [...SHEET.tags, x], textItems: [...SHEET.textItems, ...label(x.tag, 380, 350)] }));
  assert.deepEqual(r.dropped, []);
  assert.ok(r.kept.includes('21-X-7002'));
});

test('a tag written inside a box much longer than wide (a page connector, a table cell) marks nothing, even beside a symbol', () => {
  // A 80 x 12 box holding the tag, 15 pt from the WIDGET at (300, 100): a connector naming a valve of another sheet.
  const box = loop([[300, 130], [380, 130], [380, 142], [300, 142]]);
  const r = splitTagsBySymbol(input({ paths: [...SHEET.paths, box], tags: [...SHEET.tags, LOOSE], textItems: [...SHEET.textItems, text(LOOSE.tag, 306, 132)] }));
  assert.deepEqual(droppedTags(r), ['21-W-9999']);
  assert.ok(/connector|box/i.test(r.dropped[0].why), r.dropped[0].why);
  // The same box holding a tank tag: a family drawn to suit is not exempt from this.
  const tank = { tag: '21-T-8888', fc: 'T' };
  const r2 = splitTagsBySymbol(input({ paths: [...SHEET.paths, box], tags: [...SHEET.tags, tank], textItems: [...SHEET.textItems, text(tank.tag, 306, 132)] }));
  assert.deepEqual(droppedTags(r2), ['21-T-8888']);
});

test('a tag named in a sentence (a note) marks nothing, even beside a symbol; the same tag written alone beside one is kept', () => {
  const note = text('REPLACE 21-W-9999 WITH A NEW VALVE', 330, 125);
  const only = splitTagsBySymbol(input({ tags: [...SHEET.tags, LOOSE], textItems: [...SHEET.textItems, note] }));
  assert.deepEqual(droppedTags(only), ['21-W-9999']);
  assert.ok(/sentence|note/i.test(only.dropped[0].why), only.dropped[0].why);
  const both = splitTagsBySymbol(input({ tags: [...SHEET.tags, LOOSE], textItems: [...SHEET.textItems, note, ...label(LOOSE.tag, 340, 120)] }));
  assert.deepEqual(both.dropped, [], 'one place marking a symbol is enough: ' + JSON.stringify(both.dropped));
  assert.ok(both.kept.includes('21-W-9999'));
});

test('a tag with a short word beside it on its own line is still a label, not a sentence', () => {
  const r = splitTagsBySymbol(input({ tags: [...SHEET.tags, LOOSE], textItems: [...SHEET.textItems, text('21-W-9999 N/C', 340, 120)] }));
  assert.deepEqual(r.dropped, []);
});

test('a tag whose text cannot be found on the page is kept: it cannot be judged', () => {
  const r = splitTagsBySymbol(input({ tags: [...SHEET.tags, LOOSE] }));
  assert.deepEqual(r.dropped, []);
  assert.ok(r.kept.includes('21-W-9999'));
});

test('a sheet with no shapes read (no vector drawing) drops nothing, and says it did not look', () => {
  const r = splitTagsBySymbol(withLoose(380, 350, { paths: [] }));
  assert.deepEqual(r.dropped, []);
  assert.equal(r.kept.length, SHEET.tags.length + 1);
  assert.ok(r.skipped.length > 0);
});

test('no library: nothing is dropped, and it says it did not look; hostile input keeps everything and never throws', () => {
  const none = splitTagsBySymbol(withLoose(380, 350, { library: null }));
  assert.deepEqual(none.dropped, []);
  assert.ok(none.skipped.length > 0);
  for (const bad of [null, undefined, 7, 'x', {}, { tags: 7 }, { tags: [null, 3, { tag: 4 }] }]) {
    const r = splitTagsBySymbol(bad);
    assert.deepEqual(r.dropped, [], JSON.stringify(bad));
    assert.ok(Array.isArray(r.kept));
  }
});
