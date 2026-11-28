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
