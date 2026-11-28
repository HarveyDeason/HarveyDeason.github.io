// Pipework left over in a shape (pipeworkPieces in assets/js/pid-symbol-check.js): the straight lines that join a found symbol to the pipe
// around it are not "extra linework" the symbol draws. Invented geometry only; points, top-left origin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pipeworkPieces } from '../assets/js/pid-symbol-check.js';

// A segment as the splitter hands them over: [x0, y0, x1, y1, length, pathIndex].
const seg = (x0, y0, x1, y1, k = 0) => [x0, y0, x1, y1, Math.hypot(x1 - x0, y1 - y0), k];
const VALVE = [100, 100, 124, 114];   // a found symbol's box, 24 long: its longest side is the yardstick
const SIDE = 24;
// What the pipework runs on to: a long run of pipe elsewhere on the sheet, and another symbol's edge.
const RUN = seg(150, 160, 260, 160, 9);          // a horizontal run below the L
const OTHER = seg(170, 130, 170, 150, 8);        // another shape's line, where a branch ends

test('an L of pipe leading out of a found symbol and ending on other pipe is pipework', () => {
  const S = [seg(124, 107, 150, 107), seg(150, 107, 150, 160), RUN];
  assert.deepEqual(pipeworkPieces(S, [0, 1], [VALVE], SIDE, [2]), [0, 1]);
});

test('a branch drawn as several pieces end to end is one run of pipework', () => {
  const S = [seg(124, 107, 130, 107), seg(130, 107, 130, 130), seg(130, 130, 170, 130), OTHER];
  assert.deepEqual(pipeworkPieces(S, [0, 1, 2], [VALVE], SIDE, [3]), [0, 1, 2]);
});

test('a line that ends in free air is a handle or a stem of the symbol, not pipe: a T off a valve stays linework', () => {
  const T = [seg(100, 107, 80, 107), seg(80, 99, 80, 115)];   // a stem out of the valve's side with a bar across its end
  assert.deepEqual(pipeworkPieces(T, [0, 1], [VALVE], SIDE, []), []);
  const L = [seg(124, 107, 150, 107), seg(150, 107, 150, 160)];
  assert.deepEqual(pipeworkPieces(L, [0, 1], [VALVE], SIDE, []), []);
});

test('a stub shorter than the symbol is linework of the symbol, not pipe', () => {
  const S = [seg(124, 107, 132, 107), seg(132, 100, 132, 114, 8)];
  assert.deepEqual(pipeworkPieces(S, [0], [VALVE], SIDE, [1]), []);
});

test('a closed outline is not pipework, however long its sides', () => {
  const S = [seg(124, 100, 174, 100), seg(174, 100, 174, 150), seg(174, 150, 124, 150), seg(124, 150, 124, 100)];
  assert.deepEqual(pipeworkPieces(S, [0, 1, 2, 3], [VALVE], SIDE, []), []);
});

test('a slanted or curved line is not pipework', () => {
  const slant = [seg(124, 107, 150, 107), seg(150, 107, 170, 140), seg(170, 120, 170, 160, 9)];
  assert.deepEqual(pipeworkPieces(slant, [0, 1], [VALVE], SIDE, [2]), []);
  const hose = [seg(124, 107, 130, 108), seg(130, 108, 136, 106), seg(136, 106, 142, 108), seg(142, 108, 148, 106), seg(148, 106, 154, 108), seg(154, 108, 160, 106), seg(160, 100, 160, 120, 9)];
  assert.deepEqual(pipeworkPieces(hose, [0, 1, 2, 3, 4, 5], [VALVE], SIDE, [6]), []);
});

test('pipework that does not lead from a found symbol is left alone', () => {
  const S = [seg(300, 300, 350, 300), seg(350, 290, 350, 310, 9)];
  assert.deepEqual(pipeworkPieces(S, [0], [VALVE], SIDE, [1]), []);
});

test('a junction dot on the pipework is pipework; a dot standing alone, or a larger mark, is not', () => {
  const ring = (cx, cy, r, k) => { const out = []; for (let a = 0; a < 8; a++) { const t0 = a * Math.PI / 4, t1 = (a + 1) * Math.PI / 4; out.push(seg(cx + r * Math.cos(t0), cy + r * Math.sin(t0), cx + r * Math.cos(t1), cy + r * Math.sin(t1), k)); } return out; };
  const onPipe = [seg(124, 107, 150, 107, 0), seg(150, 107, 150, 160, 0), ...ring(150, 107, 1.2, 1), RUN];
  assert.deepEqual(pipeworkPieces(onPipe, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [VALVE], SIDE, [10]), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const alone = [...ring(300, 300, 1.2, 1), RUN];
  assert.deepEqual(pipeworkPieces(alone, [0, 1, 2, 3, 4, 5, 6, 7], [VALVE], SIDE, [8]), []);
  const withBig = [seg(124, 107, 150, 107, 0), seg(150, 107, 150, 160, 0), ...ring(150, 107, 6, 1), RUN];
  assert.deepEqual(pipeworkPieces(withBig, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [VALVE], SIDE, [10]), [0, 1]);
});

test('only the pieces asked about are judged, and hostile input gives none', () => {
  const S = [seg(124, 107, 150, 107), seg(150, 107, 150, 160), seg(124, 120, 160, 120), RUN];
  assert.deepEqual(pipeworkPieces(S, [0, 1], [VALVE], SIDE, [3]), [0, 1]);
  for (const bad of [null, undefined, 7, 'x', {}]) assert.deepEqual(pipeworkPieces(bad, [0], [VALVE], SIDE, [3]), []);
  assert.deepEqual(pipeworkPieces(S, [0, 1, 99, -1, 'a'], [VALVE], SIDE, [3]), [0, 1]);
  assert.deepEqual(pipeworkPieces(S, [0, 1], null, SIDE, [3]), []);
  assert.deepEqual(pipeworkPieces(S, [0, 1], [VALVE], NaN, [3]), [0, 1]);   // no usable symbol size: a small default stands in
  assert.deepEqual(pipeworkPieces(S, [0, 1], [VALVE], SIDE, 'x'), []);      // no usable "other ink": nothing is known to be joined
});

// An electrical or instrument line: a straight spine with small marks along it (the E ticks), drawn as one path, from a bubble to a valve.
const eLine = (x, y0, y1, k = 3) => {
  const out = [];
  for (let y = y0; y < y1 - 1; y += 7) out.push(seg(x, y, x + 0.1, Math.min(y + 7, y1), k));
  for (let y = y0 + 4; y < y1 - 6; y += 14) { out.push(seg(x + 3, y, x - 4, y + 1.5, k)); out.push(seg(x - 4, y + 1.5, x - 4, y + 5, k)); }   // an E-like mark across the spine
  return out;
};
const CAPILLARY_VALVE = [393, 560, 406, 585];   // the valve it runs down to
const BUBBLE_RING = seg(380, 520, 416, 520, 7);  // the bubble's lowest edge it starts from

test('a straight line with small marks along it, running from one symbol to another, is a line (an electrical line), not linework of the symbol', () => {
  const marked = eLine(398, 520, 560);
  const S = [...marked, BUBBLE_RING];
  assert.deepEqual(pipeworkPieces(S, marked.map((_, i) => i), [CAPILLARY_VALVE], 13, [S.length - 1]), marked.map((_, i) => i));
});

test('the same marked line with a free end, or with marks too big or no spine, is left as linework', () => {
  const marked = eLine(398, 520, 560);
  assert.deepEqual(pipeworkPieces(marked, marked.map((_, i) => i), [CAPILLARY_VALVE], 13, []), []);                     // nothing at the top end
  const big = [...eLine(398, 520, 560), seg(398, 540, 420, 540, 3), seg(420, 540, 420, 560, 3)];                          // a box-like part hanging off it
  assert.deepEqual(pipeworkPieces([...big, BUBBLE_RING], big.map((_, i) => i), [CAPILLARY_VALVE], 13, [big.length]), []);
  const zig = []; for (let k = 0; k < 8; k++) zig.push(seg(398 + (k % 2 ? 5 : -5), 520 + k * 5, 398 + (k % 2 ? -5 : 5), 525 + k * 5, 3));
  assert.deepEqual(pipeworkPieces([...zig, BUBBLE_RING], zig.map((_, i) => i), [CAPILLARY_VALVE], 13, [zig.length]), []); // a zigzag (a hose) has no spine
});

// A small mark on a line (the E of an electrical line, drawn italic): four short strokes crossing a line that belongs to other ink.
const eGlyph = (x, y) => [seg(x + 3.5, y, x, y + 0.1, 5), seg(x + 0.2, y, x - 1.3, y + 6.8, 5), seg(x - 1.3, y + 6.8, x - 1.3, y + 6.9, 5), seg(x - 1.3, y + 6.9, x + 2.2, y + 6.8, 5)];
const LINE_X = seg(120, 133.4, 190, 133.4, 9);            // the line the mark sits on: other ink, running past the valve
const VALVE_B = [100, 120, 124, 134];

test('a small mark sitting on a line that is other ink, not touching the symbol, is a mark on the line, not linework of the symbol', () => {
  const g = eGlyph(150, 130);
  const S = [...g, LINE_X];
  assert.deepEqual(pipeworkPieces(S, [0, 1, 2, 3], [VALVE_B], 14, [4]), [0, 1, 2, 3]);
});

test('the same mark with no line under it, touching the symbol itself, or too big, stays linework', () => {
  const g = eGlyph(150, 130);
  assert.deepEqual(pipeworkPieces(g, [0, 1, 2, 3], [VALVE_B], 14, []), []);                                   // on nothing
  const near = eGlyph(125, 130);                                                                              // against the valve box
  assert.deepEqual(pipeworkPieces([...near, seg(120, 133.4, 190, 133.4, 9)], [0, 1, 2, 3], [VALVE_B], 14, [4]), []);
  const big = [seg(145, 125, 165, 125, 6), seg(165, 125, 165, 145, 6), seg(165, 145, 145, 145, 6), seg(145, 145, 145, 125, 6)];
  assert.deepEqual(pipeworkPieces([...big, LINE_X], [0, 1, 2, 3], [VALVE_B], 14, [4]), []);
});

test('a bar or bend at the end of a line is not a mark along it: the line must run on past the mark both ways', () => {
  const stub = seg(124, 107, 140, 107, 9);                              // a pipe, cut from the shape, ending at x = 140
  const bar = [seg(140, 103, 140, 111, 5)];                             // a bar across its free end
  assert.deepEqual(pipeworkPieces([...bar, stub], [0], [VALVE], 24, [1]), []);
  const mid = [seg(132, 103, 132, 111, 5)];                             // the same bar part way along it
  assert.deepEqual(pipeworkPieces([...mid, stub], [0], [VALVE], 24, [1]), [0]);
});
