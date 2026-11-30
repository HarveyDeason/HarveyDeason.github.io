// Page connectors (the legend's PROCESS CONTINUATION MARKER): found on a sheet like any symbol, and checked for what is written inside them:
// a number or nothing, never words. Invented sheets only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../assets/js/pid-symbol-check.js';
import { reasonText } from '../assets/js/pid-symbol-check-view.js';
import { OPERATOR_LIBRARY, place, fixtureLine as line } from './fixtures/symbol-check-sheet.js';

const loop = pts => line(pts.flatMap((p, i) => [...p, ...pts[(i + 1) % pts.length]]));
// A page connector: a box with a pointed end, 60 x 12, as the legend's sample is drawn (a judge-only sample of Legend Sheet 1).
const CONNECTOR = { id: 'pc1', name: 'PROCESS CONTINUATION MARKER', legendName: 'PROCESS CONTINUATION MARKER', group: 'LINE DEMARCATION', tagId: '', sheet: '1', w: 60, h: 12,
  aliases: [], notes: [], letters: [], flags: { simple: false, stretch: false, manual: false, unmatched: false, judgeOnly: true },
  paths: [loop([[0, 0], [54, 0], [60, 6], [54, 12], [0, 12]])] };
const LIB = { ...OPERATOR_LIBRARY, symbols: [...OPERATOR_LIBRARY.symbols, CONNECTOR] };
// Writing inside the connector: pdf.js text items (a transform with the font size, a width, a height); the connector is at (100, 100) to (160, 112).
const text = (str, x = 108, y = 102) => ({ str, transform: [8, 0, 0, 8, x, y], width: str.length * 4.4, height: 8 });
const run = (items, paths = place(CONNECTOR, { x: 100, y: 100 })) => C.checkSheet({ pageSize: [300, 250], viewportTransform: [1, 0, 0, 1, 0, 0], textItems: items, tags: [], paths, library: LIB, lookups: {} });
const connectorOf = r => r.symbols.find(s => s.name === 'PROCESS CONTINUATION MARKER');
const shapeOf = r => r.shapes.find(s => s.box[0] <= 101 && s.box[2] >= 159 && s.box[1] <= 101 && s.box[3] >= 111);

const flagged = r => r.shapes.filter(s => s.reason && s.reason.kind === 'text');

test('a page connector is found as a symbol, and is not flagged when it holds a number', () => {
  const r = run([text('4001')]);
  assert.ok(connectorOf(r), 'found: ' + JSON.stringify(r.symbols.map(s => s.name)));
  assert.deepEqual(flagged(r), []);
});

test('a page connector holding nothing, or only a stray dot, is not flagged', () => {
  for (const items of [[], [text('.')], [text('-')], [text(' ')]]) {
    const r = run(items);
    assert.ok(connectorOf(r), JSON.stringify(items.map(i => i.str)));
    assert.deepEqual(flagged(r), [], JSON.stringify(items.map(i => i.str)));
  }
});

test('words inside a page connector are not to standard, and the reason gives the text', () => {
  const sh = shapeOf(run([text('TO POA BOX')]));
  assert.ok(sh, 'a shape for it');
  assert.equal(sh.verdict, 'not-standard', JSON.stringify(sh));
  assert.equal(sh.standard, false);
  assert.deepEqual(sh.reason, { kind: 'text', text: 'TO POA BOX' });
});

test('a number with a letter is not a number: flagged; words beside the connector, not inside it, are fine', () => {
  assert.deepEqual(shapeOf(run([text('4001A')])).reason, { kind: 'text', text: '4001A' });
  const beside = run([text('TO POA BOX', 108, 125)]);
  assert.ok(connectorOf(beside));
  assert.deepEqual(flagged(beside), []);
});

test('connectorTextProblem: numbers and punctuation only are fine; anything with a letter is returned', () => {
  assert.equal(C.connectorTextProblem(['4001']), '');
  assert.equal(C.connectorTextProblem(['.', '4005']), '');
  assert.equal(C.connectorTextProblem([]), '');
  assert.equal(C.connectorTextProblem(['TO', 'POA', 'BOX']), 'TO POA BOX');
  assert.equal(C.connectorTextProblem(['4001', 'A']), '4001 A');
  for (const bad of [null, undefined, 7, 'x', {}, [null, 3]]) assert.equal(C.connectorTextProblem(bad), '');
});

test('the reason reads as words: text inside a page connector, numbers only or nothing', () => {
  assert.equal(reasonText({ reason: { kind: 'text', text: 'TO POA BOX' } }), 'text inside a page connector: "TO POA BOX" (a number or nothing only)');
  assert.equal(reasonText({ reason: { kind: 'text' } }), 'text inside a page connector (a number or nothing only)');
});

// ── A connector drawn at another size or shape than the legend's is not to standard, whether or not the legend's marker matches it ──
const plate = (x, y, w, h, tip = h / 2) => ({ segs: [[x, y], [x + w - tip, y], [x + w, y + h / 2], [x + w - tip, y + h], [x, y + h]].flatMap((p, i, a) => [...p, ...a[(i + 1) % a.length]]), width: 0.7, stroked: true, filled: false, grey: 0 });
const odd = r => r.shapes.filter(s => s.reason && s.reason.kind === 'connector');

test('a page connector the legend marker does not match (another size) is not to standard, with its size and the standard size', () => {
  const r = run([text('4001', 308, 302)], [...place(CONNECTOR, { x: 100, y: 100 }), plate(300, 300, 90, 30, 15)]);
  assert.equal(odd(r).length, 1, JSON.stringify(r.shapes.map(s => [s.box, s.verdict, s.reason])));
  const sh = odd(r)[0];
  assert.equal(sh.verdict, 'not-standard');
  assert.equal(sh.standard, false);
  assert.deepEqual([sh.reason.w, sh.reason.h, sh.reason.stdW, sh.reason.stdH], [90, 30, 60, 12]);
  assert.ok(!sh.reason.text, 'it holds a number only');
});

test('a connector of the standard size, found by the marker, is not flagged; one with words inside carries its text in the reason', () => {
  assert.deepEqual(odd(run([text('4001')])), []);
  const r = run([text('TO UPAVON RESERVOIR', 308, 302)], [...place(CONNECTOR, { x: 100, y: 100 }), plate(300, 300, 90, 30, 15)]);
  assert.equal(odd(r)[0].reason.text, 'TO UPAVON RESERVOIR');
});

test('the reason reads as words: the connector size against the standard size, and any text', () => {
  assert.equal(reasonText({ reason: { kind: 'connector', w: 90, h: 30, stdW: 60, stdH: 12 } }), 'page connector 90 × 30 pt, not the standard 60 × 12 pt');
  assert.equal(reasonText({ reason: { kind: 'connector', w: 90, h: 30, stdW: 60, stdH: 12, text: 'TO POA BOX' } }), 'page connector 90 × 30 pt, not the standard 60 × 12 pt; text inside: "TO POA BOX"');
});

test('with no page connector in the legend there is no standard to judge against: nothing is flagged', () => {
  const noMarker = { ...LIB, symbols: LIB.symbols.filter(x => x.name !== 'PROCESS CONTINUATION MARKER') };
  const r = C.checkSheet({ pageSize: [300, 250], viewportTransform: [1, 0, 0, 1, 0, 0], textItems: [], tags: [], paths: [plate(300, 300, 90, 30, 15)], library: noMarker, lookups: {} });
  assert.deepEqual(odd(r), []);
});
