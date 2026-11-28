// Phase 3: the shape splitter. Invented linework only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../assets/js/pid-sheet-read.js';
import { LIBRARY, BUBBLES, place, bodyWithHandle, fixtureLine as line } from './fixtures/symbol-check-sheet.js';

const W = LIBRARY.symbols.find(s => s.name === 'WIDGET');
const RING = BUBBLES.find(s => s.name === 'RING');
const OPT = { minSide: 6, maxSide: 60, longRun: 40 };
const near = (a, b, tol = 1) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
const kindOf = (r, i) => (r.lines.find(l => l.pieces.includes(i)) || {}).kind || null;
// Segment indexes of the given paths, in the order sheetShapes flattens them (every test path is plain ink).
function indexesOf(paths, from) {
  const out = []; let at = 0;
  paths.forEach(p => { const n = p.segs.length / 4; if (from.includes(p)) for (let k = 0; k < n; k++) out.push(at + k); at += n; });
  return out;
}

test('the pinned values', () => {
  assert.equal(R.SHAPE_JOIN, 0.5); assert.equal(R.DASH_MIN, 3); assert.equal(R.HATCH_MIN, 3);   // tuned from 4 on the owner's answers
});

test('a WIDGET on a pipe running 200 pt each side: one shape, the pipe is run line', () => {
  const pipe = [line([100, 206, 300, 206]), line([324, 206, 524, 206])];
  const paths = [...place(W, { x: 300, y: 200 }), ...pipe];
  const r = R.sheetShapes(paths, OPT);
  assert.equal(r.shapes.length, 1);
  assert.ok(near(r.shapes[0].box, [300, 200, 324, 212]), String(r.shapes[0].box));
  for (const i of indexesOf(paths, pipe)) assert.equal(kindOf(r, i), 'run');
  assert.equal(r.segments.length, 8);
  assert.ok(r.segments.every(s => s.length === 6));
});

test('a WIDGET over a pipe drawn straight through it: one shape, the pipe stays line', () => {
  const pipe = [line([100, 206, 524, 206])];
  const r = R.sheetShapes([...place(W, { x: 300, y: 200 }), ...pipe], OPT);
  assert.equal(r.shapes.length, 1);
  assert.ok(near(r.shapes[0].box, [300, 200, 324, 212]));
  assert.equal(kindOf(r, 6), 'run');
});

test('a body with a handle on its stem, on a pipe: one shape holding both', () => {
  const paths = [...bodyWithHandle(300, 200), line([100, 206, 300, 206]), line([324, 206, 524, 206])];
  const r = R.sheetShapes(paths, OPT);
  assert.equal(r.shapes.length, 1);
  assert.ok(near(r.shapes[0].box, [300, 198, 324, 212]), String(r.shapes[0].box));
  assert.equal(r.shapes[0].pieces.length, 8);
});

test('a WIDGET 15 pt from a tee on its own pipe: the stub to the tee and the branch join no shape', () => {
  // Main pipe along y = 206; the WIDGET on it at x 300-324; a tee at x 339 with a branch running up.
  const left = line([100, 206, 300, 206]), stub = line([324, 206, 339, 206]), right = line([339, 206, 539, 206]), branch = line([339, 206, 339, 100]);
  const paths = [...place(W, { x: 300, y: 200 }), left, stub, right, branch];
  const r = R.sheetShapes(paths, OPT);
  assert.equal(r.shapes.length, 1);
  assert.ok(near(r.shapes[0].box, [300, 200, 324, 212]));
  for (const i of indexesOf(paths, [stub, branch])) { assert.ok(!r.shapes[0].pieces.includes(i)); assert.ok(kindOf(r, i)); }
});

test('a WIDGET on a branch 15 pt from a tee: the branch stub joins no shape', () => {
  // Main pipe along y = 300; the branch rises from the tee at x 312, the WIDGET (turned) on it from y 261 to 285.
  const main = line([100, 300, 500, 300]), stub = line([312, 300, 312, 285]), up = line([312, 261, 312, 150]);
  const paths = [...place(W, { x: 306, y: 261, o: 1 }), main, stub, up];
  const r = R.sheetShapes(paths, OPT);
  assert.equal(r.shapes.length, 1);
  assert.ok(near(r.shapes[0].box, [306, 261, 318, 285]), String(r.shapes[0].box));
  assert.ok(!r.shapes[0].pieces.includes(indexesOf(paths, [stub])[0]));
  assert.equal(kindOf(r, indexesOf(paths, [stub])[0]), 'connector');
});

test('a ring with a 30 pt leader to a WIDGET: two shapes and one connector', () => {
  const ring = place(RING, { x: 100, y: 100 });   // centre (120, 120), radius 20
  const leader = line([140, 120, 170, 120]);
  const paths = [...ring, leader, ...place(W, { x: 170, y: 114 })];
  const r = R.sheetShapes(paths, OPT);
  assert.equal(r.shapes.length, 2);
  const con = r.lines.filter(l => l.kind === 'connector');
  assert.equal(con.length, 1);
  assert.deepEqual(con[0].pieces, indexesOf(paths, [leader]));
  assert.equal(r.shapes.filter(s => s.closed).length, 1);
});

test('a closed outline holding writing is its own shape, even when a symbol touches it', () => {
  const ring = place(RING, { x: 100, y: 100 });
  const paths = [...ring, ...place(W, { x: 140, y: 114 })];   // the WIDGET's left edge on the ring's right
  const wide = { ...OPT, maxSide: 100 };
  assert.equal(R.sheetShapes(paths, wide).shapes.length, 1);
  const r = R.sheetShapes(paths, { ...wide, writing: [[112, 115, 128, 125]] });
  assert.equal(r.shapes.length, 2);
});

test('a dashed line (3 pt dashes, 2 pt gaps, 120 pt) is dashed line, no shape', () => {
  const dashes = []; for (let x = 100; x < 220; x += 5) dashes.push(line([x, 300, x + 3, 300]));
  const r = R.sheetShapes(dashes, OPT);
  assert.equal(r.shapes.length, 0);
  assert.equal(r.lines.length, 1);
  assert.equal(r.lines[0].kind, 'dashed');
  assert.equal(r.lines[0].pieces.length, dashes.length);
});

test('a dashed diagonal line is dashed line too', () => {
  const dashes = []; for (let t = 0; t < 100; t += 6) dashes.push(line([100 + t * 0.6, 100 + t * 0.8, 100 + (t + 3.5) * 0.6, 100 + (t + 3.5) * 0.8]));
  const r = R.sheetShapes(dashes, OPT);
  assert.equal(r.shapes.length, 0);
  assert.deepEqual(r.lines.map(l => l.kind), ['dashed']);
});

test('two parallel 200 pt runs 4 pt apart with 20 short diagonals: hatch and run lines, no shape', () => {
  const paths = [line([100, 100, 300, 100]), line([100, 104, 300, 104])];
  for (let i = 0; i < 20; i++) paths.push(line([105 + i * 10, 104, 109 + i * 10, 100]));
  const r = R.sheetShapes(paths, OPT);
  assert.equal(r.shapes.length, 0);
  const kinds = new Set(r.lines.map(l => l.kind));
  assert.ok(kinds.has('hatch') && kinds.has('run'));
  assert.equal(r.lines.find(l => l.kind === 'hatch').pieces.length, 20);
});

test('a 1 pt tick and a 400 x 300 tank outline give no shape; a lone straight line is line', () => {
  const tank = [line([50, 50, 450, 50]), line([450, 50, 450, 350]), line([450, 350, 50, 350]), line([50, 350, 50, 50])];
  const lone = line([600, 200, 620, 200]);
  const r = R.sheetShapes([line([600, 100, 601, 100]), ...tank, lone], OPT);
  assert.equal(r.shapes.length, 0);
  assert.equal(kindOf(r, 5), 'run');
});

test('a symbol above the size band is not a shape', () => {
  const r = R.sheetShapes(place(W, { x: 100, y: 100, k: 3 }), OPT);   // 72 pt wide: over maxSide
  assert.equal(r.shapes.length, 0);
});

test('a shape inside the skip box is not split', () => {
  const r = R.sheetShapes(place(W, { x: 300, y: 200 }), { ...OPT, skip: [250, 150, 400, 300] });
  assert.equal(r.shapes.length, 0);
  assert.equal(r.segments.length, 0);
});

test('two WIDGETs joined by a short pipe between their edges: two shapes and a connector', () => {
  const paths = [...place(W, { x: 100, y: 100 }), line([124, 106, 144, 106]), ...place(W, { x: 144, y: 100 })];
  const r = R.sheetShapes(paths, OPT);
  assert.equal(r.shapes.length, 2);
  assert.equal(r.lines.filter(l => l.kind === 'connector').length, 1);
});

test('shape ids follow reading order', () => {
  const r = R.sheetShapes([...place(W, { x: 300, y: 300 }), ...place(W, { x: 100, y: 100 })], OPT);
  assert.deepEqual(r.shapes.map(s => s.id), [0, 1]);
  assert.ok(r.shapes[0].box[1] < r.shapes[1].box[1]);
});

test('20,000 short strokes are split in under 2 s', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const paths = [];
  for (let i = 0; i < 20000; i++) {
    const x = rnd() * 3000, y = rnd() * 2000, a = rnd() * Math.PI, l = 1 + rnd() * 6;
    paths.push(line([x, y, x + l * Math.cos(a), y + l * Math.sin(a)]));
  }
  // The better of two runs by the clock: other test files and sessions load the machine.
  let best = Infinity, r = null;
  for (let k = 0; k < 2; k++) { const t = Date.now(); r = R.sheetShapes(paths, OPT); best = Math.min(best, Date.now() - t); }
  assert.ok(best < 2000, `took ${best} ms`);
  assert.ok(Array.isArray(r.shapes));
});

test('hostile input never throws and gives nothing', () => {
  const empty = { shapes: [], lines: [], segments: [] };
  assert.deepEqual(R.sheetShapes(null, OPT), empty);
  assert.deepEqual(R.sheetShapes([{ segs: [NaN, 1, 2, 3] }, { segs: [1, 2, 3] }, null, 5, { segs: 'x' }], OPT), empty);
  assert.deepEqual(R.sheetShapes(place(W, { x: 1, y: 1 })), empty);
  assert.deepEqual(R.sheetShapes(place(W, { x: 1, y: 1 }), { minSide: NaN, maxSide: 60, longRun: 40 }), empty);
  assert.deepEqual(R.sheetShapes([line([1e9, 0, 2e9, 0]), line([0, 0, 1e300, 1e300])], OPT), empty);
  assert.doesNotThrow(() => R.sheetShapes(place(W, { x: 1, y: 1 }), { ...OPT, skip: 'x', writing: [null, [1, 'a']] }));
});

// ── Where a pipe ends and a symbol starts ─────────────────────────────────
test('a pipe network: short pipes reached from a long run through a bend and a tee are line', () => {
  // A long main; from a tee, 30 pt up, then four 20 pt zigzags (bends), then 30 pt across to a WIDGET, whose far side has a 30 pt stub with a free end.
  const main = line([0, 300, 300, 300]), up = line([100, 300, 100, 270]);
  const zig = [line([100, 270, 120, 270]), line([120, 270, 120, 250]), line([120, 250, 140, 250]), line([140, 250, 140, 270])];
  const across = line([140, 270, 130 + 40, 270]);
  const paths = [main, up, ...zig, across, ...place(W, { x: 170, y: 264 }), line([194, 270, 224, 270])];
  const r = R.sheetShapes(paths, { ...OPT, longRun: 150 });
  assert.equal(r.shapes.length, 1);
  // The 30 pt stub with a free end hangs off the WIDGET: linework too (owner, 2026-11-18).
  assert.ok(near(r.shapes[0].box, [170, 264, 194, 276]), String(r.shapes[0].box));
  for (const i of [1, 2, 3, 4, 5, 6]) assert.ok(kindOf(r, i), 'piece ' + i);
});

test('a row of sixty WIDGETs joined by 10 pt pipes is sixty shapes', () => {
  const paths = [];
  for (let i = 0; i < 60; i++) { paths.push(...place(W, { x: 100 + i * 34, y: 100 })); if (i < 59) paths.push(line([124 + i * 34, 106, 134 + i * 34, 106])); }
  const r = R.sheetShapes(paths, { ...OPT, longRun: 150, maxSide: 60 });
  assert.equal(r.shapes.length, 60);
  assert.equal(r.lines.filter(l => l.kind === 'connector').length, 59);
});

test('hatch between two short parallel lines is hatch, and the two lines go with it', () => {
  const paths = [line([100, 100, 150, 100]), line([100, 104, 150, 104])];
  for (let i = 0; i < 5; i++) paths.push(line([105 + i * 10, 104, 109 + i * 10, 100]));
  const r = R.sheetShapes(paths, { ...OPT, longRun: 150 });
  assert.equal(r.shapes.length, 0);
  assert.equal(r.lines.find(l => l.kind === 'hatch').pieces.length, 5);
  assert.ok(kindOf(r, 0) && kindOf(r, 1));
});

test('corners of a symbol never turn into line: a box a long pipe runs into at one corner stays whole', () => {
  const box = [line([200, 100, 220, 100]), line([220, 100, 220, 120]), line([220, 120, 200, 120]), line([200, 120, 200, 100])];
  const r = R.sheetShapes([line([50, -50, 200, 100]), ...box], { ...OPT, longRun: 150 });
  assert.equal(r.shapes.length, 1);
  assert.equal(r.shapes[0].pieces.length, 4);
});

test('a connector joins two shapes, never a lone straight line: a zigzag and a hexagon on a base stay whole', () => {
  const zig = R.sheetShapes([line([580, 60, 590, 75, 590, 75, 600, 60, 600, 60, 610, 75])], OPT);
  assert.equal(zig.shapes.length, 1);
  const hex = [0, 1, 2, 3, 4, 5].map(i => [108 + 8 * Math.cos(i * Math.PI / 3), 106.928 + 8 * Math.sin(i * Math.PI / 3)]);
  const ring = line(hex.flatMap((p, i) => [...p, ...hex[(i + 1) % 6]]));
  const r = R.sheetShapes([ring, line([104, 113.856, 100, 122]), line([100, 122, 116, 122])], OPT);
  assert.equal(r.shapes.length, 1);
  assert.equal(r.shapes[0].pieces.length, 8);
});

test('a cell too full to scan says so: capped, never a silent split', () => {
  // 600 short strokes piled in one 10 pt cell, then a WIDGET beside them.
  const pile = [];
  for (let i = 0; i < 600; i++) pile.push(line([200 + (i % 30) * 0.3, 200 + Math.floor(i / 30) * 0.4, 200.2 + (i % 30) * 0.3, 200.3 + Math.floor(i / 30) * 0.4]));
  const r = R.sheetShapes(pile, OPT);
  assert.ok(r.capped > 0, String(r.capped));
  const plain = R.sheetShapes(place(W, { x: 300, y: 200 }), OPT);
  assert.equal(plain.capped, undefined);
});

// ── The owner's answers on a real printed sheet (2026-11-18), as invented cases ──
const OPT2 = { ...OPT, minShort: 2.65 };
const poly = pts => line(pts.flatMap((p, i) => (i ? [...pts[i - 1], ...p] : [])).slice(0));
const closedPoly = pts => line(pts.flatMap((p, i) => [...p, ...pts[(i + 1) % pts.length]]));

test('owner: two valves joined by a short lagged pipe (3 hatch strokes) stay two shapes', () => {
  // Three parallel lines (the lagged pipe's edges and centre line); each diagonal split at the centre line; the first cut short.
  const paths = [...place(W, { x: 100, y: 100 }), ...place(W, { x: 154, y: 100 }), line([124, 103, 154, 103]), line([124, 106, 152, 106]), line([124, 109, 150, 109])];
  // As on the real sheet, the last diagonal ends exactly at the lines' ends, so they are no T connectors.
  paths.push(line([124, 108.4, 125.6, 106]), line([125.6, 106, 127.6, 103]));
  for (let i = 1; i < 3; i++) paths.push(line([124 + i * 13, 109, 126 + i * 13, 106]), line([126 + i * 13, 106, 128 + i * 13, 103]));
  const r = R.sheetShapes(paths, { ...OPT2, longRun: 150 });
  assert.equal(r.shapes.length, 2, JSON.stringify(r.shapes.map(x => x.box)));
});

test('owner: an arrowhead on a line is linework; a triangle with a bar (a check valve) is still a shape', () => {
  const arrow = [closedPoly([[96, 100], [104, 100], [100, 115]]), line([100, 40, 100, 200])];
  const r = R.sheetShapes(arrow, OPT2);
  assert.equal(r.shapes.length, 0, JSON.stringify(r.shapes.map(x => x.box)));
  assert.ok(r.lines.some(l => l.kind === 'arrow'));
  const check = [closedPoly([[96, 100], [104, 100], [100, 112]]), line([94, 112, 106, 112]), line([100, 40, 100, 100]), line([100, 112, 100, 200])];
  assert.equal(R.sheetShapes(check, OPT2).shapes.length, 1);
});

test('owner: a shape thinner than any legend symbol is linework', () => {
  const sliver = [closedPoly([[100, 100], [160, 100], [160, 101], [100, 101]])];
  assert.equal(R.sheetShapes(sliver, { ...OPT2, longRun: 150 }).shapes.length, 0);
  assert.equal(R.sheetShapes(sliver, { ...OPT, longRun: 150 }).shapes.length, 1);   // no minShort given: judged as before
});

test('owner: a square-cornered L, T or + of plain lines is linework; a Y is still a shape', () => {
  const L = [line([100, 100, 130, 100]), line([130, 100, 130, 120])];
  const T = [line([200, 100, 240, 100]), line([220, 100, 220, 125])];
  const plus = [line([300, 110, 330, 110]), line([315, 95, 315, 125])];
  assert.equal(R.sheetShapes([...L, ...T, ...plus], OPT2).shapes.length, 0);
  const Y = [line([400, 100, 410, 110]), line([420, 100, 410, 110]), line([410, 110, 410, 125])];
  assert.equal(R.sheetShapes(Y, OPT2).shapes.length, 1);
});

test('owner: a straight line hanging off a shape with a free end is linework; a stroke from a corner stays', () => {
  const tail = [...place(W, { x: 100, y: 100 }), line([100, 106, 75, 106])];
  const r = R.sheetShapes(tail, OPT2);
  assert.equal(r.shapes.length, 1);
  assert.ok(near(r.shapes[0].box, [100, 100, 124, 112]), String(r.shapes[0].box));
  const corner = [...place(W, { x: 100, y: 100 }), line([124, 100, 129.66, 94.34])];
  assert.equal(R.sheetShapes(corner, OPT2).shapes[0].pieces.length, 7);
});

test('owner: a short stem is not cut when it would leave a piece too small to be a symbol', () => {
  // A hexagon on a stem whose foot stands on the base of a small triangle (too small to be a shape alone).
  const hex = [0, 1, 2, 3, 4, 5].map(i => [108 + 8 * Math.cos(i * Math.PI / 3), 106.928 + 8 * Math.sin(i * Math.PI / 3)]);
  const paths = [closedPoly(hex), line([108, 113.856, 108, 124]), closedPoly([[105.5, 124], [110.5, 124], [108, 120]])];
  const r = R.sheetShapes(paths, OPT2);
  assert.equal(r.shapes.length, 1);
  assert.ok(r.shapes[0].box[3] >= 123.5, String(r.shapes[0].box));
});

test('owner: stacked curved lines close together are one shape', () => {
  const arc = (y, w) => poly(Array.from({ length: 9 }, (_, i) => { const t = (i / 8) * 2 - 1; return [200 + t * w, y + 2.5 * t * t]; }));
  const paths = [arc(100, 6), arc(103.5, 8), arc(107, 10), arc(110.5, 12), arc(114, 14)];
  const r = R.sheetShapes(paths, OPT2);
  assert.equal(r.shapes.length, 1, JSON.stringify(r.shapes.map(x => x.box)));
});

test('owner: a long label box with writing in it (a page connector) is not judged; a bubble still is', () => {
  const label = [closedPoly([[100, 100], [160, 100], [166, 106], [160, 112], [100, 112]])];
  const r = R.sheetShapes(label, { ...OPT2, maxSide: 100, longRun: 150, writing: [[105, 102, 150, 110]] });
  assert.equal(r.shapes.length, 0);
  assert.equal(R.sheetShapes(label, { ...OPT2, maxSide: 100, longRun: 150 }).shapes.length, 1);   // no writing in it: judged
  const ring = R.sheetShapes(place(RING, { x: 100, y: 100 }), { ...OPT2, writing: [[112, 115, 128, 125]] });
  assert.equal(ring.shapes.length, 1);
});

test('owner: arcs drawn with three 4 pt pieces each, stacked close, are one shape', () => {
  const arc = (y, w) => poly(Array.from({ length: 4 }, (_, i) => { const t = (i / 3) * 2 - 1; return [300 + t * w, y + 1.2 * t * t]; }));
  const r = R.sheetShapes([arc(100, 6), arc(103, 6.5), arc(106, 7), arc(109, 7.5)], OPT2);
  assert.equal(r.shapes.length, 1, JSON.stringify(r.shapes.map(x => x.box)));
});

test('owner: border marks in the outer strip of the page are not judged', () => {
  const mark = [closedPoly([[490, 2], [510, 2], [500, 14]])];
  assert.equal(R.sheetShapes(mark, { ...OPT2, page: [1000, 700] }).shapes.length, 0);
  assert.equal(R.sheetShapes(mark, OPT2).shapes.length, 1);   // page size unknown: judged
  const inner = [closedPoly([[490, 40], [510, 40], [500, 52]])];
  assert.equal(R.sheetShapes(inner, { ...OPT2, page: [1000, 700] }).shapes.length, 1);
});

test('owner: an arrowhead drawn four times with tiny rounding differences is still an arrowhead', () => {
  const tri = d => closedPoly([[96 + d, 100 - d], [104 - d, 100 + d], [100 + d, 115 - d]]);
  const r = R.sheetShapes([tri(0), tri(1e-5), tri(-2e-5), tri(3e-6), line([100, 115, 100, 300])], { ...OPT2, longRun: 150 });
  assert.equal(r.shapes.length, 0, JSON.stringify(r.shapes.map(x => x.box)));
});

test('owner: a small arrowhead on a short line (not long enough to be pipe) is linework, the line too', () => {
  const r = R.sheetShapes([line([100, 100, 140, 100]), closedPoly([[110, 100], [117, 98.3], [117, 101.7]])], { ...OPT2, longRun: 150 });
  assert.equal(r.shapes.length, 0, JSON.stringify(r.shapes.map(x => x.box)));
  // A check valve on a short pipe is no arrowhead: its bar makes the rest no triangle.
  const cv = [line([100, 100, 140, 100]), closedPoly([[110, 100], [117, 96], [117, 104]]), line([110, 95, 110, 105])];
  assert.equal(R.sheetShapes(cv, { ...OPT2, longRun: 150 }).shapes.length, 1);
});

// ── Round 2 of the owner's answers (2026-11-18) ──
const arcPts = (cx, cy, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
test('owner 2: a rounded pipe bend and a crossover hop are linework; a zigzag and a stack of arcs are not', () => {
  const bend = poly([[100, 100], [100, 130], ...arcPts(110, 130, 10, Math.PI, Math.PI / 2, 6).slice(1), [140, 140]]);
  const hop = poly(arcPts(200, 120, 6, Math.PI, 0, 8));
  const r = R.sheetShapes([bend, hop, line([140, 120, 194, 120]), line([206, 120, 260, 120])], OPT2);
  assert.equal(r.shapes.length, 0, JSON.stringify(r.shapes.map(x => x.box)));
  assert.equal(R.sheetShapes([line([580, 60, 590, 75, 590, 75, 600, 60, 600, 60, 610, 75])], OPT2).shapes.length, 1);
});

test('owner 2: small triangles are listed for the judge as arrowhead candidates, drawn copies counted once', () => {
  const tri = d => closedPoly([[102 + d, 134], [110 + d, 134], [106 + d, 124]]);
  const r = R.sheetShapes([...place(W, { x: 100, y: 100, o: 1 }), tri(0), tri(1e-5)], { ...OPT2, longRun: 150 });
  // Every small triangle is a candidate (the WIDGET's two as well); the judge decides which are left over.
  assert.equal(r.arrows.length, 3);
  assert.equal(r.arrows.filter(m => m.length === 6).length, 1);
  assert.equal(R.sheetShapes(place(W, { x: 100, y: 100 }), OPT2).arrows.length, 2);
  assert.deepEqual(R.sheetShapes([line([0, 0, 50, 0])], OPT2).arrows, []);
});

test('owner 2: a line with small marks along it, 3 pt tall (an electrical line), is linework', () => {
  const paths = [line([100, 100, 125, 100])];
  for (let i = 0; i < 3; i++) paths.push(poly([[104 + i * 7, 98.5], [106 + i * 7, 101.5], [108 + i * 7, 98.5]]));
  assert.equal(R.sheetShapes(paths, { ...OPT2, longRun: 150 }).shapes.length, 0);
});

// Contractor set (2026-11-20): two valves joined by a bent pipe made one group bigger than any symbol, and it was
// dropped with no box. An oversized group gives up its open straight pieces (its pipework) and is grouped again.
test('two WIDGETs joined by a bent pipe, the whole too big for a symbol: each WIDGET is a shape, the pipe is linework', () => {
  const pipe = [line([124, 106, 150, 106]), line([150, 106, 150, 146]), line([150, 146, 190, 146])];
  const paths = [...place(W, { x: 100, y: 100 }), ...pipe, ...place(W, { x: 190, y: 140 })];
  const r = R.sheetShapes(paths, OPT);
  assert.equal(r.shapes.length, 2, JSON.stringify(r.shapes.map(x => x.box)));
  assert.ok(r.shapes.some(x => near(x.box, [100, 100, 124, 112])) && r.shapes.some(x => near(x.box, [190, 140, 214, 152])), JSON.stringify(r.shapes.map(x => x.box)));
  for (const i of indexesOf(paths, pipe)) assert.ok(['run', 'connector'].includes(kindOf(r, i)), String(kindOf(r, i)));
});

// Binder test 4 (2026-11-25). A run of symbols on one thick pipe was boxed as one shape, and a reducer on a stub off a
// pipe with a check valve 20 pt along it as one: two causes, both in what the splitter takes for linework.
test('a symbol of more than 300 pieces joined by a short pipe to another is a shape, the pipe a connector', () => {
  // A hatched valve is hundreds of tiny strips; the connector rule gave up on any group over 300 pieces (a side turning under 0.02 rad would merge with the next, so 310).
  const sides = 310, ring = line(Array.from({ length: sides }, (_, i) => { const a = 2 * Math.PI * i / sides, b = 2 * Math.PI * (i + 1) / sides; return [100 + 20 * Math.cos(a), 100 + 20 * Math.sin(a), 100 + 20 * Math.cos(b), 100 + 20 * Math.sin(b)]; }).flat());
  const pipe = line([100, 120, 100, 132]);
  const paths = [ring, pipe, closedPoly([[88, 132], [112, 132], [112, 144], [88, 144]])];
  const r = R.sheetShapes(paths, { ...OPT, maxSide: 100 });
  assert.equal(r.shapes.length, 2, JSON.stringify(r.shapes.map(x => x.box)));
  assert.equal(kindOf(r, indexesOf(paths, [pipe])[0]), 'connector');
  assert.ok(r.shapes.every(x => !x.pieces.includes(indexesOf(paths, [pipe])[0])));
});

// The sheet's own frame is one closed path with writing inside it (the title block): no chain "stands inside an outline
// holding writing" on its account. Only a bubble's or a label's outline keeps a bar across it from being linework.
const FRAME = closedPoly([[0, 0], [500, 0], [500, 300], [0, 300]]);
const FRAME_WRITING = [[300, 20, 330, 30]];
test('a straight line hanging off a shape with a free end is linework on a sheet whose frame holds writing', () => {
  const r = R.sheetShapes([FRAME, ...place(W, { x: 100, y: 100 }), line([100, 106, 75, 106])], { ...OPT2, maxSide: 100, writing: FRAME_WRITING });
  const s = r.shapes.filter(x => x.box[2] - x.box[0] < 400);
  assert.equal(s.length, 1, JSON.stringify(r.shapes.map(x => x.box)));
  assert.ok(near(s[0].box, [100, 100, 124, 112]), String(s[0].box));
});
test('a reducer on a pipe stub off a pipe, and a check valve 20 pt along the pipe: two shapes, not one', () => {
  const reducerTop = line([100, 100, 110, 100]), reducer = poly([[110, 100], [115, 120], [95, 120], [100, 100]]);
  const stub = line([105, 120, 105, 150]), pipe = line([50, 150, 180, 150]), up = line([105, 60, 105, 100]);
  const check = poly([[180, 143], [194, 150], [180, 157]]), bar = line([194, 143, 194, 157]), base = line([180, 143, 180, 157]);
  const paths = [FRAME, reducerTop, reducer, stub, pipe, up, check, bar, base];
  for (const writing of [[], FRAME_WRITING]) {
    const r = R.sheetShapes(paths, { ...OPT2, maxSide: 200, longRun: 150, writing });
    const inner = r.shapes.filter(x => x.box[2] - x.box[0] < 400);
    assert.equal(inner.length, 2, JSON.stringify(inner.map(x => x.box)));
    assert.ok(inner.some(x => near(x.box, [95, 100, 115, 120])) && inner.some(x => near(x.box, [180, 143, 194, 157])), JSON.stringify(inner.map(x => x.box)));
  }
});

// 4030 (2026-11-27): two FLEXIBLE HOSEs joined by a pipe drawn as a curve were one shape, so neither was judged on its own ("not 2 in one
// box"). A straight chain on the ends of which two shapes stand is a connector; so is a smooth open curve between two shapes.
const bend = (p0, p1, p2, p3, n = 12) => {
  const at = t => { const u = 1 - t; return [u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]; };
  const segs = []; for (let k = 0; k < n; k++) segs.push(...at(k / n), ...at((k + 1) / n));
  return line(segs);
};
test('two WIDGETs joined by a smooth curve: two shapes, the curve a connector line', () => {
  const curve = bend([124, 106], [140, 106], [140, 131], [130, 131]);
  const paths = [...place(W, { x: 100, y: 100 }), curve, ...place(W, { x: 130, y: 125 })];
  const r = R.sheetShapes(paths, OPT);
  assert.equal(r.shapes.length, 2, JSON.stringify(r.shapes.map(s => s.box)));
  assert.ok(r.shapes.some(s => near(s.box, [100, 100, 124, 112])) && r.shapes.some(s => near(s.box, [130, 125, 154, 137])), JSON.stringify(r.shapes.map(s => s.box)));
  assert.ok(indexesOf(paths, [curve]).every(i => kindOf(r, i) === 'connector'));
});
test('a curve with one free end is not a connector: it stays with the shape it leaves', () => {
  const curve = bend([124, 106], [140, 106], [140, 131], [135, 140]);
  const r = R.sheetShapes([...place(W, { x: 100, y: 100 }), curve], OPT);
  assert.equal(r.shapes.length, 1);
});
test('a curve with both ends on the same shape is no connector', () => {
  const curve = bend([124, 106], [124, 140], [100, 140], [100, 106]);
  const r = R.sheetShapes([...place(W, { x: 100, y: 100 }), curve], OPT);
  assert.equal(r.shapes.length, 1);
});
test('an arc standing between two others and carrying on from each smoothly (a wavy hose) is no connector: nothing is cut out of the wave', () => {
  const arc = (cx, up, n = 10) => { const r = 6, segs = []; for (let k = 0; k < n; k++) { const a0 = Math.PI * (up ? 1 - k / n : 1 + k / n), a1 = Math.PI * (up ? 1 - (k + 1) / n : 1 + (k + 1) / n);
    segs.push(cx + r * Math.cos(a0), 100 - r * Math.sin(a0), cx + r * Math.cos(a1), 100 - r * Math.sin(a1)); } return line(segs); };
  const paths = [arc(106, true), arc(118, false), arc(130, true)];   // three semicircles, each leaving the last upright
  const r = R.sheetShapes(paths, { ...OPT, minSide: 6 });
  assert.ok(paths.every(p => indexesOf(paths, [p]).every(i => kindOf(r, i) !== 'connector')), JSON.stringify(r.lines.map(l => l.kind)));
});

// Lagging is broken wherever a symbol interrupts the pipe, so each stretch has only two strokes between its two sides.
const lagged = strokes => {
  const paths = [];
  for (const [y0, y1] of [[100, 123], [141, 164]]) paths.push(line([100, y0, 100, y1]), line([111.4, y0, 111.4, y1]));
  for (const s of strokes) paths.push(line(s));
  return paths;
};

test('lagging broken by a gap: two strokes in each stretch between the same two lines are one hatch, and the sides go with it', () => {
  const diag = [[100, 111.4, 111.4, 100], [100, 123, 111.4, 111.6], [100, 152.4, 111.4, 141], [100, 164, 111.4, 152.6]];
  const r = R.sheetShapes(lagged(diag), { ...OPT, longRun: 150 });
  assert.equal(r.shapes.length, 0, JSON.stringify(r.shapes.map(x => x.box)));
  assert.equal(r.lines.filter(l => l.kind === 'hatch').reduce((n, l) => n + l.pieces.length, 0), 4);
});

test('a saw-tooth between the same two broken lines (a hose) is not lagging: strokes crossing one another', () => {
  const saw = [[100, 100, 111.4, 111.4], [111.4, 111.4, 100, 123], [100, 141, 111.4, 152.4], [111.4, 152.4, 100, 164]];
  const r = R.sheetShapes(lagged(saw), { ...OPT, longRun: 150 });
  assert.equal(r.lines.filter(l => l.kind === 'hatch').length, 0);
});

test('lone strokes repeated between two lines far apart (parts of symbols down a sheet) are not lagging', () => {
  const paths = [line([100, 100, 100, 123]), line([111.4, 100, 111.4, 123]), line([100, 241, 100, 264]), line([111.4, 241, 111.4, 264])];
  paths.push(line([100, 111.4, 111.4, 100]), line([100, 252.4, 111.4, 241]));
  const r = R.sheetShapes(paths, { ...OPT, longRun: 150 });
  assert.equal(r.lines.filter(l => l.kind === 'hatch').length, 0);
});

// A short stretch of lagging (SP51 rev C03): two dashed lines 11.3 apart with only two diagonal strokes between them.
const dashedAt = y => Array.from({ length: 7 }, (_, k) => line([100 + 5.9 * k, y, 104.2 + 5.9 * k, y]));
const twoStrokes = [line([101, 111.3, 112.3, 100]), line([113, 111.3, 124.3, 100])];

test('lagging with only two strokes between two dashed lines is hatch, and no shape', () => {
  const r = R.sheetShapes([...dashedAt(100), ...dashedAt(111.3), ...twoStrokes], { ...OPT, longRun: 150 });
  assert.equal(r.shapes.length, 0, JSON.stringify(r.shapes.map(x => x.box)));
  assert.equal(r.lines.filter(l => l.kind === 'hatch').reduce((n, l) => n + l.pieces.length, 0), 2);
});

test('two strokes between two solid lines are not taken as hatch (the dashed lines are what mark lagging)', () => {
  const r = R.sheetShapes([line([100, 100, 150, 100]), line([100, 111.3, 150, 111.3]), ...twoStrokes], { ...OPT, longRun: 150 });
  assert.equal(r.lines.filter(l => l.kind === 'hatch').length, 0);
});
