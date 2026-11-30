// Tags with symbols (assets/js/pid-tag-symbols.js): a tag in a family the legend can check needs a drawn shape beside it, or it is not a tag
// (a line number, a table row, a connector's text). A family drawn to suit (tanks, kiosks) or with no symbol in the legend is exempt.
// Invented sheets only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitTagsBySymbol } from '../assets/js/pid-tag-symbols.js';
import { LIBRARY, LOOKUPS, SHEET, label } from './fixtures/symbol-check-sheet.js';

const input = (extra = {}) => ({ paths: SHEET.paths, textItems: SHEET.textItems, viewportTransform: SHEET.viewportTransform, tags: SHEET.tags, pageSize: [500, 400], library: LIBRARY, lookups: LOOKUPS, ...extra });
// A tag of a checkable family (W: WIDGET) written where nothing is drawn.
const LOOSE = { tag: '21-W-9999', fc: 'W' };
const withLoose = (x = 380, y = 350, extra = {}) => input({ tags: [...SHEET.tags, LOOSE], textItems: [...SHEET.textItems, ...label(LOOSE.tag, x, y)], ...extra });

test('tags beside their symbols are kept; the sheet\'s own tags are all kept', () => {
  const r = splitTagsBySymbol(input());
  assert.deepEqual(r.notTags, [], JSON.stringify(r));
  assert.equal(r.kept.length, SHEET.tags.length);
  assert.equal(r.skipped, '');
});

test('a tag of a checkable family with nothing drawn beside it is not a tag, and the reason says so', () => {
  const r = splitTagsBySymbol(withLoose());
  assert.deepEqual(r.notTags.map(t => t.tag), ['21-W-9999']);
  assert.ok(/no symbol/i.test(r.notTags[0].why), r.notTags[0].why);
  assert.equal(r.kept.length, SHEET.tags.length);
  assert.ok(!r.kept.includes('21-W-9999'));
});

test('beside means within the search radius of the tag: a shape 30 pt away keeps it, one 100 pt away does not', () => {
  // The WIDGET at (300, 100)-(324, 112) has its own tag; put the loose tag about 18 pt from it, then far from everything.
  const near = splitTagsBySymbol(withLoose(340, 120));
  assert.deepEqual(near.notTags, [], 'a tag 18 pt from a shape keeps it: ' + JSON.stringify(near.notTags));
  const far = splitTagsBySymbol(withLoose(440, 360));
  assert.deepEqual(far.notTags.map(t => t.tag), ['21-W-9999']);
});

test('a tag in a family with no symbol in the legend, or drawn to suit, is exempt even with nothing drawn beside it', () => {
  const x = { tag: '21-X-7002', fc: 'X' };               // no symbol carries X
  const r = splitTagsBySymbol(input({ tags: [...SHEET.tags, x], textItems: [...SHEET.textItems, ...label(x.tag, 380, 350)] }));
  assert.deepEqual(r.notTags, []);
  assert.ok(r.kept.includes('21-X-7002'));
});

test('a tag whose text cannot be found on the page is kept: it cannot be judged', () => {
  const r = splitTagsBySymbol(input({ tags: [...SHEET.tags, LOOSE] }));
  assert.deepEqual(r.notTags, []);
  assert.ok(r.kept.includes('21-W-9999'));
});

test('a sheet with no shapes read (no vector drawing) drops nothing, and says it did not look', () => {
  const r = splitTagsBySymbol(withLoose(380, 350, { paths: [] }));
  assert.deepEqual(r.notTags, []);
  assert.equal(r.kept.length, SHEET.tags.length + 1);
  assert.ok(r.skipped.length > 0);
});

test('no library: nothing is dropped, and it says it did not look; hostile input keeps everything and never throws', () => {
  const none = splitTagsBySymbol(withLoose(380, 350, { library: null }));
  assert.deepEqual(none.notTags, []);
  assert.ok(none.skipped.length > 0);
  for (const bad of [null, undefined, 7, 'x', {}, { tags: 7 }, { tags: [null, 3, { tag: 4 }] }]) {
    const r = splitTagsBySymbol(bad);
    assert.deepEqual(r.notTags, [], JSON.stringify(bad));
    assert.ok(Array.isArray(r.kept));
  }
});
