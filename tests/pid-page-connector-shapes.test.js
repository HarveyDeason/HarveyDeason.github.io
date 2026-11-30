// Finding page connectors from their drawn shape (assets/js/pid-page-connectors.js): a box with a pointed end, much longer than wide. Invented
// geometry only; points, top-left origin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findConnectors } from '../assets/js/pid-page-connectors.js';

const seg = (x0, y0, x1, y1) => [x0, y0, x1, y1];
// A closed outline as one path: a polygon's corners in order.
const poly = pts => ({ segs: pts.flatMap((p, i) => seg(...p, ...pts[(i + 1) % pts.length])), width: 0.7, stroked: true, filled: false, grey: 0 });
// A home plate pointing right: w long overall, h tall, the point `tip` long.
const plateRight = (x, y, w, h, tip = h / 2) => [[x, y], [x + w - tip, y], [x + w, y + h / 2], [x + w - tip, y + h], [x, y + h]];
const plateLeft = (x, y, w, h, tip = h / 2) => [[x + w, y], [x + tip, y], [x, y + h / 2], [x + tip, y + h], [x + w, y + h]];
const plateDown = (x, y, w, h, tip = w / 2) => [[x, y], [x + w, y], [x + w, y + h - tip], [x + w / 2, y + h], [x, y + h - tip]];
const box = r => r.box.map(v => Math.round(v * 10) / 10);

test('a box with a pointed end, much longer than wide, is a page connector, whichever way it points', () => {
  assert.deepEqual(findConnectors([poly(plateRight(100, 100, 86, 14, 7))]).map(box), [[100, 100, 186, 114]]);
  assert.deepEqual(findConnectors([poly(plateLeft(100, 200, 86, 14, 7))]).map(box), [[100, 200, 186, 214]]);
  assert.deepEqual(findConnectors([poly(plateDown(300, 100, 14, 86, 7))]).map(box), [[300, 100, 314, 186]]);
  const r = findConnectors([poly(plateRight(100, 100, 64, 19, 9))])[0];
  assert.equal(Math.round(r.w), 64); assert.equal(Math.round(r.h), 19);   // its length and its width
});

test('a plain rectangle, a square-ish pentagon, a small one, a hexagon and a triangle are not page connectors', () => {
  assert.deepEqual(findConnectors([poly([[100, 100], [186, 100], [186, 114], [100, 114]])]), []);            // no point
  assert.deepEqual(findConnectors([poly(plateRight(100, 100, 40, 30, 15))]), []);                            // not much longer than wide
  assert.deepEqual(findConnectors([poly(plateRight(100, 100, 24, 8, 4))]), []);                              // small: a valve's part, not a connector
  assert.deepEqual(findConnectors([poly([[100, 107], [107, 100], [179, 100], [186, 107], [179, 114], [107, 114]])]), []);   // pointed at both ends
  assert.deepEqual(findConnectors([poly([[100, 100], [190, 107], [100, 114]])]), []);                        // a triangle
});

test('the point must be on the middle line: a lopsided pentagon is not one', () => {
  assert.deepEqual(findConnectors([poly([[100, 100], [179, 100], [186, 101], [179, 114], [100, 114]])]), []);
});

test('several in a sheet are all found, along with other paths that are not outlines; hostile input gives none', () => {
  const lines = [{ segs: [0, 0, 500, 0], width: 1, stroked: true, filled: false, grey: 0 }];
  const r = findConnectors([...lines, poly(plateRight(100, 100, 86, 14, 7)), poly(plateRight(100, 300, 86, 14, 7))]);
  assert.equal(r.length, 2);
  for (const bad of [null, undefined, 7, 'x', {}, [null, 3, { segs: 'x' }, { segs: [NaN, 1, 2, 3] }]]) assert.deepEqual(findConnectors(bad), []);
});

test('a path with the outline drawn in pieces, ends meeting, is still found; a gap in it is not', () => {
  const pts = plateRight(100, 100, 86, 14, 7), closed = pts.flatMap((p, i) => seg(...p, ...pts[(i + 1) % pts.length]));
  const asTwo = [{ segs: closed.slice(0, 8), width: 0.7 }, { segs: closed.slice(8), width: 0.7 }];
  assert.equal(findConnectors(asTwo).length, 1);
  const open = [{ segs: closed.slice(0, 16), width: 0.7 }];   // the last edge missing
  assert.deepEqual(findConnectors(open), []);
});

test('the same connector is found at any sheet scale, with a little drawing noise: corners that miss each other by a fraction of a point', () => {
  // A sheet printed at 41% is read scaled up 2.46 times; the edges of a real drawing miss each other at the corners by a few hundredths of a point.
  for (const f of [1, 1 / 0.407, 3, 4]) {
    const pts = plateRight(100 * f, 100 * f, 64 * f, 19 * f, 9.5 * f);
    const edges = pts.map((p, i) => { const q = pts[(i + 1) % pts.length], j = (i % 2 ? 0.2 : -0.2) * f; return seg(p[0] + j, p[1], q[0] - j, q[1]); });
    const r = findConnectors([{ segs: edges.flat(), width: 0.7 }]);
    assert.equal(r.length, 1, 'scale ' + f);
    assert.equal(Math.round(r[0].w / f), 64);
  }
});
