// tests/tank-drawing-core.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  A3, STANDARD_SCALES, STAMP, FIXED_NOTE, DEFAULT_PROJECTION_MM, PULL_DEFAULT_ANGLES,
  normaliseAngle, planPoint, projectShell, faceHalfWidth, tagFor, sheetText,
} from '../assets/js/tank-drawing-core.js';

const approx = (a, b, tol = 1e-6) =>
  assert.ok(Math.abs(a - b) <= tol, `expected ${a} ≈ ${b} (±${tol})`);

test('constants', () => {
  assert.deepEqual(A3, { w: 420, h: 297, margin: 10 });
  assert.deepEqual(STANDARD_SCALES, [10, 20, 25, 50, 100, 200]);
  assert.equal(DEFAULT_PROJECTION_MM, 150);
  assert.deepEqual(PULL_DEFAULT_ANGLES, { inlet: 0, outlet: 180, overflow: 90 });
  assert.equal(STAMP, 'INDICATIVE - FOR QUOTATION ONLY - NOT FOR CONSTRUCTION');
  assert.equal(FIXED_NOTE,
    'ALL DIMENSIONS IN MILLIMETRES. HEIGHTS ARE ABOVE TANK FLOOR. DO NOT SCALE. DIMENSIONS ARE INTERNAL.');
});

test('normaliseAngle', () => {
  assert.equal(normaliseAngle(360), 0);
  assert.equal(normaliseAngle(-90), 270);
  assert.equal(normaliseAngle(725), 5);
  assert.equal(normaliseAngle(0), 0);
  assert.equal(normaliseAngle(NaN), 0);
});

test('planPoint: 0 at top, clockwise', () => {
  const a = planPoint(2, 0); approx(a.x, 0); approx(a.y, 2);
  const b = planPoint(2, 90); approx(b.x, 2); approx(b.y, 0);
  const c = planPoint(2, 180); approx(c.x, 0); approx(c.y, -2);
});

test('projectShell front view (from 180 looking to 0)', () => {
  let p = projectShell('front', 1, 180); approx(p.x, 0); assert.equal(p.side, 'near');
  p = projectShell('front', 1, 0); approx(p.x, 0); assert.equal(p.side, 'far');
  p = projectShell('front', 1, 90); approx(p.x, 1); assert.equal(p.side, 'edge');
  p = projectShell('front', 1, 270); approx(p.x, -1); assert.equal(p.side, 'edge');
  p = projectShell('front', 1, 135); approx(p.x, 0.7071, 1e-4); assert.equal(p.side, 'near');
});

test('projectShell side view (from 90 looking to 270)', () => {
  let p = projectShell('side', 1, 90); approx(p.x, 0); assert.equal(p.side, 'near');
  p = projectShell('side', 1, 270); approx(p.x, 0); assert.equal(p.side, 'far');
  p = projectShell('side', 1, 0); approx(p.x, 1); assert.equal(p.side, 'edge');
  p = projectShell('side', 1, 180); approx(p.x, -1); assert.equal(p.side, 'edge');
  p = projectShell('side', 1, 45); approx(p.x, 0.7071, 1e-4); assert.equal(p.side, 'near');
});

test('faceHalfWidth', () => {
  approx(faceHalfWidth('front', 200, 180), 100);
  approx(faceHalfWidth('front', 200, 90), 0);
  approx(faceHalfWidth('side', 200, 90), 100);
  approx(faceHalfWidth('side', 200, 0), 0);
});

test('tagFor', () => {
  assert.equal(tagFor(0), 'N1');
  assert.equal(tagFor(11), 'N12');
});

test('sheetText', () => {
  assert.equal(sheetText('A – B — C ‘q’ “d” ℄ ✓'), 'A - B - C \'q\' "d" CL ');
  assert.equal(sheetText('25°, 3 m³'), '25°, 3 m³');
  assert.equal(sheetText(null), '');
});
