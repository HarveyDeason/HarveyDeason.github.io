// tests/tank-drawing-core.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  A3, STANDARD_SCALES, STAMP, FIXED_NOTE, DEFAULT_PROJECTION_MM, PULL_DEFAULT_ANGLES,
  normaliseAngle, planPoint, projectShell, faceHalfWidth, tagFor, sheetText,
  defaultModel, newConnection, restoreModel, validConnection, checkDrawing, drawingFileName,
  pullFromTank, pullSignature, stalePull, bands, ZONES, ANNOT, PALETTE, chooseScale, scaleFits, annotFor, wrapText, buildSheet,
  viewFrames, viewPrims, primitivesToPdf, renderSheetPdf,
} from '../assets/js/tank-drawing-core.js';
import fs from 'node:fs';
import vm from 'node:vm';
import { calcTank } from '../assets/js/hydro-core.js';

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

// ---- Task 2: model, persistence, validation, checks ----

const TODAY = '2026-12-16';
const withConns = (conns, tank = { diameter: 3, height: 4 }, levels = null) => ({
  ...defaultModel(TODAY), tank, connections: conns, levels,
});
const shell = (id, dn, height, angle) => ({ ...newConnection(defaultModel(TODAY)), id, location: 'shell', dn, height, angle });
const base = (id, dn, offset, angle) => ({ ...newConnection(defaultModel(TODAY)), id, location: 'base', dn, offset, angle });
const kinds = (m) => checkDrawing(m).map((i) => i.kind);

test('defaultModel', () => {
  const m = defaultModel(TODAY);
  assert.deepEqual(m.tank, { diameter: 3, height: 3 });
  assert.deepEqual(m.connections, []);
  assert.equal(m.levels, null);
  assert.equal(m.notes, '');
  assert.equal(m.title.revision, 'P01');
  assert.equal(m.title.drawingTitle, 'Tank general arrangement');
  assert.equal(m.title.date, TODAY);
  assert.equal(m.scale, 'auto');
  assert.equal(m.showVolumes, true);
});

test('newConnection defaults and unique ids', () => {
  const m = defaultModel(TODAY);
  const c = newConnection(m);
  assert.equal(c.location, 'shell');
  assert.equal(c.dn, 100);
  assert.equal(c.height, 1.5);
  assert.equal(c.angle, 0);
  assert.equal(c.projection, 150);
  assert.equal(c.angleSet, true);
  assert.equal(c.pulled, null);
  m.connections.push(c);
  const d = newConnection(m);
  assert.notEqual(d.id, c.id);
  m.connections.push(d);
  m.connections.splice(0, 1);
  const e = newConnection(m);
  assert.ok(!m.connections.some((x) => x.id === e.id));
});

test('restoreModel falls back to defaults and never throws', () => {
  const d = defaultModel(TODAY);
  for (const bad of ['{bad', 'null', '{}', null, undefined, '', '[]', '5', '"x"'])
    assert.deepEqual(restoreModel(bad, TODAY), d, String(bad));
});

test('restoreModel fills missing fields and drops bad parts', () => {
  const r = restoreModel(JSON.stringify({
    title: { projectName: 'P' }, tank: { diameter: 5 }, connections: 'nope', notes: 7, levels: 'x',
  }), TODAY);
  assert.equal(r.title.projectName, 'P');
  assert.equal(r.title.revision, 'P01');
  assert.equal(r.title.date, TODAY);
  assert.deepEqual(r.tank, { diameter: 5, height: 3 });
  assert.deepEqual(r.connections, []);
  assert.equal(r.notes, '');
  assert.equal(r.levels, null);
});

test('restoreModel fills connection fields and rejects wrong types', () => {
  const r = restoreModel(JSON.stringify({
    tank: { diameter: 3, height: 4 },
    connections: [{ id: 'a', dn: '150', service: 5, location: 'base' }, null, 'x', { id: 'a' }],
  }), TODAY);
  assert.equal(r.connections.length, 2);
  const [c0, c1] = r.connections;
  assert.equal(c0.dn, 100);
  assert.equal(c0.service, '');
  assert.equal(c0.location, 'base');
  assert.equal(c0.height, 2);
  assert.equal(c0.projection, 150);
  assert.equal(c0.angleSet, true);
  assert.equal(c0.pulled, null);
  assert.notEqual(c1.id, c0.id);
});

test('restoreModel round trips', () => {
  const m = defaultModel(TODAY);
  m.title.projectName = 'X';
  m.tank = { diameter: 4.2, height: 3.7 };
  m.notes = 'hello';
  m.levels = { datum: 0.4, datumLabel: 'Outlet CL', mwl: 3, twl: 3.2, controlling: 3.4 };
  m.connections.push({ ...newConnection(m), service: 'Inlet', pulled: 'inlet', angleSet: false });
  m.connections.push({ ...newConnection(m), location: 'base', offset: 0.5, angle: 45 });
  assert.deepEqual(restoreModel(JSON.stringify(m), TODAY), m);
});

test('validConnection', () => {
  const c = newConnection(defaultModel(TODAY));
  assert.deepEqual(validConnection(c), []);
  for (const dn of ['', 0, -5]) assert.ok(validConnection({ ...c, dn }).includes('dn'));
  assert.ok(validConnection({ ...c, height: NaN }).includes('height'));
  assert.ok(validConnection({ ...c, location: 'base', offset: -1 }).includes('offset'));
  assert.ok(validConnection({ ...c, projection: -1 }).includes('projection'));
  assert.ok(validConnection({ ...c, angle: NaN }).includes('angle'));
  assert.deepEqual(validConnection({ ...c, height: 99 }), []);
});

test('checkDrawing above top / below floor', () => {
  assert.deepEqual(checkDrawing(withConns([shell('a', 200, 3.95, 0)])), [{ kind: 'aboveTop', ids: ['a'] }]);
  assert.deepEqual(checkDrawing(withConns([shell('a', 200, 0.05, 0)])), [{ kind: 'belowFloor', ids: ['a'] }]);
  assert.deepEqual(checkDrawing(withConns([shell('a', 200, 2.0, 0)])), []);
});

test('checkDrawing outside base', () => {
  assert.deepEqual(checkDrawing(withConns([base('a', 200, 1.45, 0)])), [{ kind: 'outsideBase', ids: ['a'] }]);
  assert.deepEqual(checkDrawing(withConns([base('a', 200, 1.35, 0)])), []);
});

test('checkDrawing shell clashes', () => {
  const a = shell('a', 200, 2, 0);
  assert.deepEqual(checkDrawing(withConns([a, shell('b', 200, 2, 5)])), [{ kind: 'clash', ids: ['a', 'b'] }]);
  assert.deepEqual(kinds(withConns([a, shell('b', 200, 2, 10)])), []);
  assert.deepEqual(checkDrawing(withConns([shell('a', 200, 2, 358), shell('b', 200, 2, 3)])),
    [{ kind: 'clash', ids: ['a', 'b'] }]);
  assert.deepEqual(kinds(withConns([a, shell('b', 200, 3, 0)])), []);
  assert.deepEqual(kinds(withConns([a, shell('b', 200, 1, 0)])), []);
});

test('checkDrawing base clashes', () => {
  assert.deepEqual(checkDrawing(withConns([base('a', 150, 0.5, 0), base('b', 150, 0.5, 10)])),
    [{ kind: 'clash', ids: ['a', 'b'] }]);
  assert.deepEqual(kinds(withConns([base('a', 150, 0.5, 0), base('b', 150, 0.5, 180)])), []);
});

test('checkDrawing levels and angle not set', () => {
  const lv = { datum: 0, datumLabel: 'Outlet CL', mwl: 3, twl: 3.5, controlling: 4.2 };
  assert.deepEqual(checkDrawing(withConns([], { diameter: 3, height: 4 }, lv)), [{ kind: 'levelAboveTop', ids: [] }]);
  assert.deepEqual(kinds(withConns([], { diameter: 3, height: 4 }, { ...lv, controlling: 3.9 })), []);
  const p = { ...shell('a', 100, 2, 0), pulled: 'inlet', angleSet: false };
  assert.deepEqual(checkDrawing(withConns([p])), [{ kind: 'angleNotSet', ids: ['a'] }]);
});

test('checkDrawing skips invalid rows', () => {
  const bad = [shell('a', 200, NaN, 0), shell('b', 0, 3.99, 0), shell('c', 200, 2, 0), shell('d', 200, 2, NaN),
    { ...shell('e', 200, 2, 0), pulled: 'inlet', angleSet: false, dn: -1 }];
  assert.deepEqual(checkDrawing(withConns(bad)), []);
});

test('drawingFileName', () => {
  assert.equal(drawingFileName({ projectNumber: 'P-123', drawingTitle: 'Tank GA / east', revision: 'P01' }, TODAY),
    'P-123_Tank GA - east_P01.pdf');
  assert.equal(drawingFileName({ projectNumber: '', drawingTitle: ' ', revision: '' }, TODAY),
    'HydroSizer_Drawing_2026-12-16.pdf');
  assert.equal(drawingFileName({ projectNumber: 'a:?b', drawingTitle: 'x', revision: '' }, TODAY), 'a - b_x.pdf');
});

// ---- Task 3: pull from Tank sizing, bands ----
function tankIn(over = {}) {
  const base = {
    tankDiameter: 5, workingVolume: 100, freeboard: 0.5,
    outlet: { orientation: 'horizontal', dn: 200, datumHeight: 0.6, bellOd: null,
      flowMode: 'velocity', flowLs: 0, velocity: 1.5 },
    inlet: { invert: 0.5, dn: 100, flowLs: 10 },
    overflow: { on: true, dn: 300, cd: 0.61 },
  };
  return {
    ...base, ...over,
    outlet: { ...base.outlet, ...over.outlet },
    inlet: { ...base.inlet, ...over.inlet },
    overflow: { ...base.overflow, ...over.overflow },
  };
}
const pull = (over, existing = null) => {
  const input = tankIn(over);
  const result = calcTank(input);
  return { input, result, model: pullFromTank(input, result, existing, '2026-12-16') };
};

test('pullFromTank: horizontal outlet, overflow on', () => {
  const { input, result, model } = pull();
  assert.equal(model.tank.diameter, 5);
  assert.equal(model.tank.height, result.top);
  assert.deepEqual(model.connections.map((c) => c.service), ['Inlet', 'Outlet', 'Overflow']);
  assert.deepEqual(model.connections.map((c) => c.pulled), ['inlet', 'outlet', 'overflow']);
  assert.ok(model.connections.every((c) => c.location === 'shell' && c.angleSet === false));
  assert.deepEqual(model.connections.map((c) => c.angle), [0, 180, 90]);
  approx(model.connections[0].height, input.inlet.invert + input.inlet.dn / 2000);
  approx(model.connections[1].height, input.outlet.datumHeight);
  approx(model.connections[2].height, result.twl + input.overflow.dn / 2000);
  assert.deepEqual(model.connections.map((c) => c.dn), [100, 200, 300]);
  assert.deepEqual(model.levels, {
    datum: result.datum, datumLabel: 'Outlet CL', mwl: result.mwl, twl: result.twl,
    controlling: result.controllingLevel,
  });
  assert.equal(model.title.date, '2026-12-16');
  assert.equal(model.title.drawingTitle, 'Tank general arrangement');
});

test('pullFromTank: vertical outlet is a base row', () => {
  const { model } = pull({ outlet: { orientation: 'vertical' } });
  const o = model.connections.find((c) => c.pulled === 'outlet');
  assert.equal(o.location, 'base');
  assert.equal(o.offset, 0);
  assert.equal(model.levels.datumLabel, 'Outlet inlet plane');
});

test('pullFromTank: overflow off has no Overflow row', () => {
  const { model } = pull({ overflow: { on: false } });
  assert.deepEqual(model.connections.map((c) => c.pulled), ['inlet', 'outlet']);
});

test('pullFromTank: not ok throws', () => {
  assert.throws(() => pullFromTank({}, { ok: false, errors: ['x'] }, null, '2026-12-16'),
    { message: 'Fix the Tank sizing inputs first.' });
});

test('pullFromTank: re-pull keeps hand rows and user edits', () => {
  const first = pull().model;
  first.title.projectName = 'Proj';
  first.notes = 'my notes';
  first.connections.push({ ...newConnection(first), service: 'Drain' });
  const inl = first.connections[0];
  Object.assign(inl, { angle: 45, angleSet: true, projection: 300, notes: 'n', service: 'Feed' });

  const second = pull({ inlet: { dn: 150, invert: 1 } }, first).model;
  assert.equal(second.title.projectName, 'Proj');
  assert.equal(second.notes, 'my notes');
  assert.equal(second.connections.at(-1).service, 'Drain');
  assert.equal(second.connections.length, 4);
  const i2 = second.connections[0];
  assert.deepEqual([i2.angle, i2.angleSet, i2.projection, i2.notes, i2.service], [45, true, 300, 'n', 'Feed']);
  assert.equal(i2.dn, 150);
  approx(i2.height, 1 + 150 / 2000);
  assert.equal(first.connections[0].dn, 100, 'existing not mutated');

  const off = pull({ overflow: { on: false } }, first);
  assert.ok(!off.model.connections.some((c) => c.pulled === 'overflow'));
  assert.equal(off.model.connections.at(-1).service, 'Drain');
});

test('pullFromTank: outlet flipped to vertical keeps angle and notes', () => {
  const first = pull().model;
  Object.assign(first.connections[1], { angle: 200, angleSet: true, notes: 'keep' });
  const v = pull({ outlet: { orientation: 'vertical' } }, first).model;
  const o = v.connections.find((c) => c.pulled === 'outlet');
  assert.equal(o.location, 'base');
  assert.equal(o.angle, 200);
  assert.equal(o.notes, 'keep');
  assert.equal(o.angleSet, true);
});

test('bands', () => {
  const { model } = pull();
  const b = bands(model.levels, model.tank);
  const names = ['Dead volume', 'Submergence', 'Working volume', 'Ullage', 'Freeboard'];
  const lv = model.levels;
  const expectFrom = [0, lv.datum, lv.mwl, lv.twl, lv.controlling];
  const expectTo = [lv.datum, lv.mwl, lv.twl, lv.controlling, model.tank.height];
  const present = names.map((n, i) => i).filter((i) => expectTo[i] - expectFrom[i] > 1e-9);
  assert.deepEqual(b.map((x) => x.name), present.map((i) => names[i]));
  for (const x of b) {
    const i = names.indexOf(x.name);
    approx(x.from, expectFrom[i]); approx(x.to, expectTo[i]);
    approx(x.depth, x.to - x.from);
    approx(x.volume, Math.PI * 25 / 4 * x.depth, 1e-9);
  }
  assert.equal(b.length === 5 || lv.controlling === lv.twl, true);
});

test('bands: TWL controlling omits Ullage; short tank omits Freeboard', () => {
  const lv = { datum: 0.6, datumLabel: 'Outlet CL', mwl: 1, twl: 4, controlling: 4 };
  const b = bands(lv, { diameter: 5, height: 5 });
  assert.deepEqual(b.map((x) => x.name),
    ['Dead volume', 'Submergence', 'Working volume', 'Freeboard']);
  const short = bands({ ...lv, controlling: 4.5 }, { diameter: 5, height: 4.2 });
  assert.ok(!short.some((x) => x.name === 'Freeboard'));
  assert.ok(short.every((x) => x.depth > 0 && x.volume >= 0));
});

test('bands: diameter changes volume; null levels; bad diameter', () => {
  const lv = { datum: 1, datumLabel: 'Outlet CL', mwl: 2, twl: 3, controlling: 3.5 };
  const a = bands(lv, { diameter: 2, height: 4 });
  const c = bands(lv, { diameter: 4, height: 4 });
  approx(c[0].volume, a[0].volume * 4);
  assert.deepEqual(bands(null, { diameter: 2, height: 4 }), []);
  assert.ok(bands(lv, { diameter: NaN, height: 4 }).every((x) => x.volume === 0));
  assert.ok(bands(lv, { diameter: -1, height: 4 }).every((x) => x.volume === 0));
});

test('bands: height below TWL clamps to the shell', () => {
  const lv = { datum: 0.6, datumLabel: 'Outlet CL', mwl: 1, twl: 4, controlling: 4.5 };
  const H = 3;
  const b = bands(lv, { diameter: 2, height: H });
  assert.deepEqual(b.map((x) => x.name), ['Dead volume', 'Submergence', 'Working volume']);
  assert.ok(b.every((x) => x.to <= H && x.from < H));
  const wv = b[2];
  approx(wv.from, 1); approx(wv.to, 3); approx(wv.depth, 2);
  approx(wv.volume, Math.PI * 2, 1e-9);
  const total = b.reduce((s, x) => s + x.volume, 0);
  approx(total, Math.PI * 3, 1e-9);
  assert.ok(total <= Math.PI * 1 * H + 1e-9);
  // height at or below the datum: only Dead volume remains, clamped.
  const low = bands(lv, { diameter: 2, height: 0.5 });
  assert.deepEqual(low.map((x) => x.name), ['Dead volume']);
  approx(low[0].to, 0.5);
});

// ---- Task 4/5R: sheet frame, in the mock-up's look ----

const estW = (t, size) => t.length * 0.55 * size * 0.3528;
const conn = (over = {}) => ({ ...newConnection({ connections: [], tank: { height: 4 } }), ...over });
const mdl = (D, H, conns = []) => ({ ...defaultModel('2026-12-16'), tank: { diameter: D, height: H }, connections: conns });
const texts = (sheet) => sheet.pages.flat().filter((p) => p.type === 'text');
const inZone = (p, z) => (p.x ?? p.cx ?? p.x1) >= z.x - 1e-9 && (p.x ?? p.cx ?? p.x1) <= z.x + z.w + 1e-9
  && (p.y ?? p.cy ?? p.y1) >= z.y - 1e-9 && (p.y ?? p.cy ?? p.y1) <= z.y + z.h + 1e-9;

// The approved mock-up's tank (docs/superpowers/specs/2026-12-16-hydrosizer-drawings-mockup.svg).
function mockModel(over = {}) {
  const input = {
    tankDiameter: 5, workingVolume: 100, freeboard: 0.5,
    outlet: { orientation: 'horizontal', dn: 200, datumHeight: 0.6, bellOd: null, flowMode: 'flow', flowLs: 47.12, velocity: 1.5 },
    inlet: { invert: 6.4, dn: 300, flowLs: 40 },
    overflow: { on: true, dn: 300, cd: 0.61 },
  };
  const r = calcTank(input);
  assert.equal(r.ok, true);
  const m = pullFromTank(input, r, null, '2026-12-16');
  m.title = { ...m.title, projectName: 'Example STW storm tank', projectNumber: 'P-1234', drawnBy: 'H. Deason' };
  [[0, 0], [1, 180], [2, 30]].forEach(([i, a]) => { m.connections[i].angle = a; m.connections[i].angleSet = true; });
  const add = (o) => m.connections.push({ ...newConnection(m), ...o });
  add({ service: 'Drain', dn: 150, height: 0.15, angle: 270 });
  add({ service: 'Vent', dn: 100, height: m.tank.height - 0.25, angle: 45, notes: 'PN16 flange' });
  add({ service: 'Sump drain', location: 'base', dn: 100, offset: 1.5, angle: 135, projection: 200 });
  m.notes = 'GRP sectional tank, insulated. Access hatch and ladder on roof by supplier.';
  return Object.assign(m, over);
}

test('chooseScale: fits every view; standard means the next one up does not fit', () => {
  for (const [D, H, base] of [[1, 1], [3, 4], [2, 12], [8, 3], [30, 10], [3, 4, true]]) {
    const conns = [conn({ dn: 150, projection: 150 })];
    if (base) conns.push(conn({ id: 'b', location: 'base', offset: 0, projection: 300 }));
    const m = mdl(D, H, conns);
    const { denominator: den, standard, fallback } = chooseScale(m);
    assert.equal(fallback, false);
    assert.ok(scaleFits(m, den), `${D}x${H} fits at 1:${den}`);
    if (standard) {
      assert.ok(STANDARD_SCALES.includes(den));
      const i = STANDARD_SCALES.indexOf(den);
      if (i > 0) assert.ok(!scaleFits(m, STANDARD_SCALES[i - 1]));
    } else {
      assert.ok(Number.isInteger(den) && den > 200 && !scaleFits(m, den - 1));
    }
  }
  assert.deepEqual(chooseScale(mdl(3, 4)), { denominator: 50, standard: true, fallback: false });
  const big = chooseScale(mdl(30, 10, [conn()]));
  assert.equal(big.standard, false);
  assert.ok(Number.isInteger(big.denominator));
  assert.deepEqual(chooseScale(mdl(NaN, 4)), { denominator: 50, standard: true, fallback: false });
});

test('scaleFits agrees with chooseScale: Auto is the smallest fitting standard scale', () => {
  const models = [mockModel(), mdl(3, 4, [conn()]), mdl(1, 1), mdl(2, 12), mdl(8, 3),
    mdl(3, 4, [conn({ location: 'base', projection: 400 })])];
  for (const m of models) {
    const fitting = STANDARD_SCALES.filter((d) => scaleFits(m, d));
    const auto = chooseScale(m);
    if (fitting.length) assert.equal(auto.denominator, Math.min(...fitting));
    else assert.equal(auto.standard, false);
    // once a scale fits, every smaller drawing scale (larger denominator) fits too
    for (let i = 1; i < STANDARD_SCALES.length; i++) {
      if (scaleFits(m, STANDARD_SCALES[i - 1])) assert.ok(scaleFits(m, STANDARD_SCALES[i]));
    }
    for (const d of STANDARD_SCALES) {
      const c = chooseScale({ ...m, scale: d });
      if (scaleFits(m, d)) assert.deepEqual(c, { denominator: d, standard: true, fallback: false });
      else assert.equal(c.fallback, true);
    }
  }
});

test('mock-up tank: Auto picks 1:50; a chosen scale that fits wins; one that does not falls back', () => {
  const m = mockModel();
  assert.deepEqual(chooseScale(m), { denominator: 50, standard: true, fallback: false });
  assert.ok(scaleFits(m, 50) && !scaleFits(m, 25));
  const big = buildSheet({ ...m, scale: 20 });
  assert.deepEqual(big.scale, { denominator: 50, standard: true, fallback: true });
  assert.ok(big.issues.some((i) => i.kind === 'scaleFallback' && i.requested === 20 && i.ids.length === 0));
  const small = buildSheet({ ...m, scale: 100 });
  assert.deepEqual(small.scale, { denominator: 100, standard: true, fallback: false });
  assert.ok(!small.issues.some((i) => i.kind === 'scaleFallback'));
  assert.ok(texts(small).some((p) => p.text === '1:100 @ A3'));
  assert.ok(!buildSheet(m).issues.some((i) => i.kind === 'scaleFallback'));
});

test('restoreModel: scale and showVolumes', () => {
  const old = restoreModel(JSON.stringify({ tank: { diameter: 5, height: 7 } }), TODAY);
  assert.equal(old.scale, 'auto');
  assert.equal(old.showVolumes, true);
  assert.equal(restoreModel(JSON.stringify({ scale: 25, showVolumes: false }), TODAY).scale, 25);
  assert.equal(restoreModel(JSON.stringify({ scale: 25, showVolumes: false }), TODAY).showVolumes, false);
  for (const bad of [33, '50', null, 0, -20, {}]) assert.equal(restoreModel(JSON.stringify({ scale: bad }), TODAY).scale, 'auto', String(bad));
  assert.equal(restoreModel(JSON.stringify({ showVolumes: 'no' }), TODAY).showVolumes, true);
  const m = mockModel({ scale: 100, showVolumes: false });
  assert.deepEqual(restoreModel(JSON.stringify(m), TODAY), m);
});

test('pullFromTank keeps the scale and the volumes toggle on a re-pull', () => {
  const first = mockModel({ scale: 100, showVolumes: false });
  const again = pullFromTank(tankIn(), calcTank(tankIn()), first, TODAY);
  assert.equal(again.scale, 100);
  assert.equal(again.showVolumes, false);
});

test('wrapText: width respected, long words hard-broken, empty gives []', () => {
  const lines = wrapText('the quick brown fox jumps over the lazy dog '.repeat(5), 7, 40);
  assert.ok(lines.length > 1);
  for (const l of lines) assert.ok(estW(l, 7) <= 40 + 1e-9);
  const hard = wrapText('x'.repeat(200), 7, 40);
  assert.ok(hard.length > 1 && hard.join('') === 'x'.repeat(200));
  for (const l of hard) assert.ok(estW(l, 7) <= 40 + 1e-9);
  assert.deepEqual(wrapText('', 7, 40), []);
  assert.deepEqual(wrapText('   ', 7, 40), []);
});

test('buildSheet: default model has frame, stamp, note, scale, schedule header', () => {
  const m = defaultModel('2026-12-16');
  m.title.projectName = 'Alpha WTW'; m.title.projectNumber = 'P-123'; m.title.drawnBy = 'AB';
  const sh = buildSheet(m);
  assert.equal(sh.pages.length, 1);
  assert.deepEqual(sh.issues, checkDrawing(m));
  const t = texts(sh).map((x) => x.text);
  assert.ok(t.includes(STAMP));
  assert.ok(t.includes(FIXED_NOTE) || t.join(' ').includes(FIXED_NOTE));
  assert.ok(t.includes('SCALE') && t.includes('1:50 @ A3'));
  for (const v of ['Alpha WTW', 'P-123', 'AB', 'P01', '2026-12-16', 'Tank general arrangement']) {
    assert.ok(t.includes(v), v);
  }
  for (const h of ['TAG', 'SERVICE', 'DN', 'LOC', 'HT / OFF', 'ANGLE', 'PROJ', 'NOTES', 'No connections']) {
    assert.ok(t.includes(h), h);
  }
  assert.ok(!/ytl|wessex|harvey|hydrosizer/i.test(t.join('|')));
  assert.ok(sh.pages[0].some((p) => p.type === 'rect' && p.x === 10 && p.y === 10 && p.w === 400 && p.h === 277));
});

test('title block: green stamp band, white bold stamp, the mock-up labels', () => {
  const sh = buildSheet(mockModel());
  const pg = sh.pages[0], T = ZONES.TITLE;
  const band = pg.find((p) => p.type === 'rect' && p.fill === PALETTE.green && p.x === T.x && p.y === T.y && p.w === T.w);
  assert.ok(band && band.h > 5);
  const stamp = pg.find((p) => p.type === 'text' && p.text === STAMP);
  assert.equal(stamp.color, PALETTE.white);
  assert.equal(stamp.bold, true);
  assert.ok(stamp.y > band.y && stamp.y < band.y + band.h);
  const t = texts(sh).filter((p) => inZone(p, T)).map((p) => p.text);
  for (const l of ['PROJECT', 'TITLE', 'PROJECT NO.', 'DRAWN', 'DATE', 'REV', 'SCALE', 'PROJECTION', 'Third angle', '1:50 @ A3']) {
    assert.ok(t.includes(l), l);
  }
  const rev = pg.find((p) => p.type === 'text' && p.text === 'P01');
  assert.equal(rev.color, PALETTE.green);
});

test('buildSheet: schedule rows, tags by position, whole-mm heights', () => {
  const conns = [];
  for (let i = 0; i < 6; i++) conns.push(conn({ id: 'c' + i, service: 'S' + i, height: 1.25, angle: i === 1 ? 22.5 : 135 }));
  const sh = buildSheet(mdl(3, 4, conns));
  const t = texts(sh).map((x) => x.text);
  const sch = texts(sh).filter((x) => inZone(x, ZONES.SCHEDULE)).map((x) => x.text);
  for (let i = 1; i <= 6; i++) assert.equal(sch.filter((x) => x === 'N' + i).length, 1);
  assert.equal(t.filter((x) => x === '1250').length, 6);
  assert.ok(t.includes('22.5°') && t.includes('135°') && t.includes('150') && t.includes('Shell'));
  assert.ok(!t.includes('No connections'));
  const base = buildSheet(mdl(3, 4, [conn({ location: 'base', offset: 0.5, angle: 90 })]));
  const bt = texts(base).map((x) => x.text);
  assert.ok(bt.includes('Base') && bt.includes('500'));
});

test('schedule and volumes tables: stone rules between rows, no cell grid, tag pills', () => {
  const sh = buildSheet(mockModel());
  const pg = sh.pages[0];
  const S = ZONES.SCHEDULE, I = ZONES.INFO;
  const inRect = (p, z) => p.x1 >= z.x && p.x1 <= z.x + z.w && p.y1 >= z.y && p.y1 <= z.y + z.h;
  const sRules = pg.filter((p) => p.type === 'line' && p.stroke === PALETTE.rule && inRect(p, S) && p.y1 === p.y2);
  assert.ok(sRules.length >= 6);
  const iRules = pg.filter((p) => p.type === 'line' && p.stroke === PALETTE.rule && inRect(p, I) && p.y1 === p.y2 && p.y1 < 60);
  assert.ok(iRules.length >= 4);
  for (const z of [S, I]) {
    // no vertical lines inside the tables and no outlined cell rectangles
    assert.ok(!pg.some((p) => p.type === 'line' && p.x1 === p.x2 && p.x1 > z.x && p.x1 < z.x + z.w && p.y1 >= z.y && p.y1 < z.y + z.h));
    assert.ok(!pg.some((p) => p.type === 'rect' && !p.rx && p.x > z.x && p.x < z.x + z.w && p.y >= z.y && p.y < z.y + z.h));
  }
  const pills = pg.filter((p) => p.type === 'rect' && p.rx > 0 && inZone(p, S));
  assert.equal(pills.length, 6);
  for (const p of pills) { assert.equal(p.stroke, PALETTE.green); assert.equal(p.fill, PALETTE.white); }
  for (const p of pg.filter((q) => q.type === 'text' && inZone(q, S) && /^N\d$/.test(q.text))) {
    assert.equal(p.color, PALETTE.green); assert.equal(p.bold, true);
  }
});

test('schedule: numeric cells never wrap, whole values, inside the zone', () => {
  const c = conn({ service: 'Inlet', dn: 2000, height: 12.5, angle: 337.5, projection: 1000 });
  const c2 = conn({ id: 'x', dn: 1000, height: 1.5, angle: 135.5, projection: 150 });
  const sh = buildSheet(mdl(3, 14, [c, c2]));
  const S = ZONES.SCHEDULE;
  const sch = texts(sh).filter((p) => inZone(p, S));
  for (const v of ['2000', '12500', '337.5°', '1000', '1000', '135.5°']) {
    assert.equal(sch.filter((p) => p.text === v).length, v === '1000' ? 2 : 1, v);
  }
  assert.ok(!sch.some((p) => p.text === '°' || p.text === '0' || p.text === '337.5' ));
  for (const p of sch) for (const [x] of ptsOf(p)) assert.ok(x >= S.x && x <= S.x + S.w, p.text);
  // one text primitive per cell: 8 cells per row minus the tag pill's own text counted once
  const rowY = sch.filter((p) => p.text === '2000')[0].y;
  assert.equal(sch.filter((p) => Math.abs(p.y - rowY) < 0.5 && p.type === 'text').length >= 6, true);
});

test('buildSheet: invalid rows skipped, tag by list index', () => {
  const sh = buildSheet(mdl(3, 4, [conn({ id: 'a' }), conn({ id: 'b', dn: '' }), conn({ id: 'c' })]));
  const t = texts(sh).map((x) => x.text);
  assert.ok(t.includes('N1') && t.includes('N3') && !t.includes('N2'));
  assert.ok(!t.some((x) => /^N2( |$)/.test(x)));
  assert.ok(sh.pages[0].every((p) => p.ref !== 'N2'));
  const none = buildSheet(mdl(3, 4, [conn({ dn: '' })]));
  assert.ok(texts(none).some((x) => x.text === 'No connections'));
});

test('buildSheet: pagination at 40 connections, one page at 12', () => {
  const mk = (n) => Array.from({ length: n }, (_, i) => conn({ id: 'c' + i }));
  assert.equal(buildSheet(mdl(3, 4, mk(12))).pages.length, 1);
  const sh = buildSheet(mdl(3, 4, mk(40)));
  assert.equal(sh.pages.length, 2);
  const t = sh.pages.flat().filter((p) => p.type === 'text' && inZone(p, ZONES.SCHEDULE)).map((x) => x.text);
  for (let i = 1; i <= 40; i++) assert.equal(t.filter((x) => x === 'N' + i).length, 1, 'N' + i);
  const p2 = sh.pages[1].filter((p) => p.type === 'text').map((x) => x.text);
  assert.ok(p2.includes(STAMP));
  assert.ok(p2.includes('Sheet 2 of 2') && sh.pages[0].some((p) => p.text === 'Sheet 1 of 2'));
  assert.ok(p2.filter((x) => x === 'TAG').length === 1);
  assert.ok(p2.includes('CONNECTION SCHEDULE (CONTINUED)'));
});

test('buildSheet: volumes table only when pulled', () => {
  const plain = texts(buildSheet(mdl(3, 4))).map((x) => x.text);
  assert.ok(!plain.some((x) => x.includes('Dead volume')));
  const m = mdl(4, 5);
  m.levels = { datum: 0.6, datumLabel: 'Outlet CL', mwl: 1, twl: 3, controlling: 3.5 };
  const t = texts(buildSheet(m)).map((x) => x.text);
  for (const b of bands(m.levels, m.tank)) {
    assert.ok(t.includes(b.name));
    assert.ok(t.includes(b.volume.toFixed(1)));
  }
  for (const h of ['VOLUMES', 'BAND', 'FROM', 'TO', 'DEPTH', 'm³', 'Gross to top of tank']) assert.ok(t.includes(h), h);
  const total = bands(m.levels, m.tank).reduce((q, b) => q + b.volume, 0);
  assert.ok(t.includes(total.toFixed(1)));
});

function allInside(sh) {
  for (const p of sh.pages.flat()) {
    const nums = Object.values(p).filter((v) => typeof v === 'number');
    assert.ok(nums.every(Number.isFinite), 'finite numbers');
    const lo = 10 - 1e-9, hx = 410 + 1e-9, hy = 287 + 1e-9;
    const inX = (x) => x >= lo && x <= hx, inY = (y) => y >= lo && y <= hy;
    if (p.type === 'text') {
      const w = estW(p.text, p.size);
      const [a, b] = p.align === 'center' ? [p.x - w / 2, p.x + w / 2] : p.align === 'right' ? [p.x - w, p.x] : [p.x, p.x + w];
      assert.ok(inX(a) && inX(b) && inY(p.y), `text out: ${p.text}`);
    } else if (p.type === 'line') {
      assert.ok(inX(p.x1) && inX(p.x2) && inY(p.y1) && inY(p.y2));
    } else if (p.type === 'rect') {
      assert.ok(inX(p.x) && inX(p.x + p.w) && inY(p.y) && inY(p.y + p.h));
    } else if (p.type === 'circle') {
      assert.ok(inX(p.cx - p.r) && inX(p.cx + p.r) && inY(p.cy - p.r) && inY(p.cy + p.r));
    } else if (p.type === 'polyline') {
      assert.ok(p.pts.every(([x, y]) => inX(x) && inY(y)));
    } else if (p.type === 'ellipse') {
      assert.ok(inX(p.cx - p.rx) && inX(p.cx + p.rx) && inY(p.cy - p.ry) && inY(p.cy + p.ry));
    }
  }
}

test('buildSheet: NaN tank still draws frame, title block and placeholder', () => {
  const m = mdl(NaN, 4, [conn({ dn: '' })]);
  const sh = buildSheet(m);
  const t = texts(sh).map((x) => x.text);
  assert.ok(t.includes('Enter the tank diameter and height'));
  assert.ok(t.includes(STAMP));
  assert.ok(sh.pages[0].some((p) => p.type === 'rect' && p.w === 400));
  allInside(sh);
  assert.ok(!texts(buildSheet(mdl(3, 4))).some((x) => x.text === 'Enter the tank diameter and height'));
});

test('buildSheet: long text stays inside the border', () => {
  const m = mdl(3, 4, [conn({ service: 'S'.repeat(40), notes: 'note '.repeat(40) })]);
  m.notes = 'long note words '.repeat(31).slice(0, 500);
  m.title.projectName = 'P'.repeat(80);
  m.title.drawingTitle = 'T'.repeat(120);
  m.title.revision = 'R'.repeat(40);
  allInside(buildSheet(m));
  const sh = buildSheet({ ...m, notes: ('word '.repeat(50) + '\n').repeat(30) });
  allInside(sh);
});

test('buildSheet: every text is already sheetText', () => {
  const m = mdl(3, 4, [conn({ service: 'Inlet — “main” ℃', notes: '→ ok' })]);
  m.notes = 'Smart ’quotes’';
  const sh = buildSheet(m);
  for (const p of texts(sh)) assert.equal(p.text, sheetText(p.text));
  for (const p of texts(buildSheet(mockModel()))) assert.equal(p.text, sheetText(p.text));
});

test('title block third-angle symbol: horizontal-axis cone, tall side left, end view right', () => {
  const sh = buildSheet(mdl(3, 4));
  const T = ZONES.TITLE;
  const inT = (x, y) => x >= T.x && x <= T.x + T.w && y >= T.y + 37 && y <= T.y + T.h;
  const poly = sh.pages[0].find((p) => p.type === 'polyline' && p.pts.length === 4 && p.pts.every(([x, y]) => inT(x, y)));
  assert.ok(poly);
  const [a, b, c, d] = poly.pts; // a-d left edge, b-c right edge
  assert.equal(a[0], d[0]); assert.equal(b[0], c[0]);
  assert.ok(a[0] < b[0]);
  const left = Math.abs(d[1] - a[1]), right = Math.abs(c[1] - b[1]);
  assert.ok(left > right);
  const circles = sh.pages[0].filter((p) => p.type === 'circle' && inT(p.cx, p.cy)).sort((p, q) => q.r - p.r);
  assert.equal(circles.length, 2);
  assert.ok(circles[0].cx === circles[1].cx && circles[0].cy === circles[1].cy);
  assert.ok(circles[0].cx - circles[0].r > b[0]);
  approx(circles[0].r, left / 2); approx(circles[1].r, right / 2);
  approx(circles[0].cy, (a[1] + d[1]) / 2);
});

const ptsOf = (p) => {
  if (p.type === 'text') {
    const w = estW(p.text, p.size);
    const [a, b] = p.align === 'center' ? [p.x - w / 2, p.x + w / 2] : p.align === 'right' ? [p.x - w, p.x] : [p.x, p.x + w];
    return [[a, p.y], [b, p.y]];
  }
  if (p.type === 'line') return [[p.x1, p.y1], [p.x2, p.y2]];
  if (p.type === 'rect') return [[p.x, p.y], [p.x + p.w, p.y + p.h]];
  if (p.type === 'circle') return [[p.cx - p.r, p.cy - p.r], [p.cx + p.r, p.cy + p.r]];
  if (p.type === 'ellipse') return [[p.cx - p.rx, p.cy - p.ry], [p.cx + p.rx, p.cy + p.ry]];
  return p.pts;
};

test('volumes table and notes stay inside the INFO zone', () => {
  const m = mdl(4, 5);
  m.levels = { datum: 0.6, datumLabel: 'Outlet CL', mwl: 1, twl: 3, controlling: 3.5 };
  m.notes = 'long note words '.repeat(60);
  const I = ZONES.INFO;
  for (const model of [m, { ...m, showVolumes: false }, mockModel()]) {
    const info = buildSheet(model).pages[0].filter((p) => {
      if (p.type === 'line' && (p.x1 === I.x || p.y1 === ZONES.FRONT.y)) return false; // the zone rules
      const [[x, y]] = ptsOf(p);
      return x >= I.x && x < I.x + I.w && y >= I.y && y < I.y + I.h;
    });
    assert.ok(info.length > 10);
    for (const p of info) for (const [x, y] of ptsOf(p)) {
      assert.ok(x >= I.x && x <= I.x + I.w && y >= I.y && y <= I.y + I.h, `${p.type} ${p.text || ''} ${x},${y}`);
    }
  }
});

test('volumes table: numbers are right-aligned under their headings', () => {
  const pg = buildSheet(mockModel()).pages[0];
  const heads = {};
  for (const h of ['FROM', 'TO', 'DEPTH', 'm³']) {
    heads[h] = pg.find((p) => p.type === 'text' && p.text === h && p.y < 30);
    assert.equal(heads[h].align, 'right');
  }
  const row = (txt) => pg.find((p) => p.type === 'text' && p.text === txt && p.y > 29 && p.y < 52 && p.x > ZONES.INFO.x);
  approx(row('6700').x, heads.FROM.x); // Freeboard from
  approx(row('7200').x, heads.TO.x);
  approx(row('5093').x, heads.DEPTH.x);
  approx(row('100.0').x, heads['m³'].x);
  assert.ok(heads['m³'].x < ZONES.INFO.x + ZONES.INFO.w);
});

// ---- Task 5/5R: the three views and the level bands ----

const sixConns = () => [
  conn({ id: 'a', height: 1.25, angle: 0, dn: 150 }),
  conn({ id: 'b', height: 2.5, angle: 90, dn: 100 }),
  conn({ id: 'c', height: 3, angle: 180, dn: 200 }),
  conn({ id: 'd', height: 1, angle: 270, dn: 80 }),
  conn({ id: 'e', height: 2, angle: 135, dn: 100 }),
  conn({ id: 'f', location: 'base', offset: 0.5, angle: 45, dn: 100, projection: 200 }),
];
const pulled = (m) => { m.levels = { datum: 0.6, datumLabel: 'Outlet CL', mwl: 1, twl: 3.6, controlling: 3.6 }; return m; };
const pillOf = (list, tag) => list.find((p) => p.type === 'rect' && p.rx > 0 && p.ref === tag);

test('viewFrames: shared centre and floor; views fit their zones with their margins', () => {
  const m = mdl(3, 4, sixConns());
  const den = chooseScale(m).denominator, k = 1000 / den;
  const fr = viewFrames(m, den), A = annotFor(m, den);
  assert.equal(fr.plan.cx, fr.front.cx);
  assert.equal(fr.front.floorY, fr.side.floorY);
  const e = (3 / 2 + 0.15) * k;
  assert.ok(fr.plan.cx - e >= ZONES.PLAN.x + A.plan.left && fr.plan.cx + e <= ZONES.PLAN.x + ZONES.PLAN.w - A.plan.right);
  assert.ok(fr.plan.cy - e >= ZONES.PLAN.y + A.plan.top - 1e-9 && fr.plan.cy + e <= ZONES.PLAN.y + ZONES.PLAN.h - A.plan.bottom + 1e-9);
  const top = fr.front.floorY - 4 * k, bottom = fr.front.floorY + 200 / den;
  assert.ok(top >= ZONES.FRONT.y + A.front.top - 1e-9 && bottom <= ZONES.FRONT.y + ZONES.FRONT.h - 8 + 1e-9);
  assert.ok(fr.front.cx - 1.5 * k >= ZONES.FRONT.x + A.front.left && fr.front.cx + 1.5 * k <= ZONES.FRONT.x + ZONES.FRONT.w - A.front.right);
  assert.ok(fr.side.cx - e >= ZONES.SIDE.x + A.side.left && fr.side.cx + e <= ZONES.SIDE.x + ZONES.SIDE.w - A.side.right);
  // the front's bottom margin grows with the base projection
  assert.equal(annotFor(mdl(3, 4), 50).front.bottom, 12);
  approx(annotFor(mdl(3, 4, [conn({ location: 'base', projection: 600 })]), 50).front.bottom, 20);
  assert.deepEqual(ANNOT.plan, { left: 5, right: 5, top: 5, bottom: 5 });
});

test('plan: pills by angle, datum arrow, cardinal labels, base circle', () => {
  const m = mdl(3, 4, sixConns());
  const den = chooseScale(m).denominator, k = 1000 / den;
  const fr = viewFrames(m, den), { plan } = viewPrims(m, den);
  const at = (tag) => { const p = pillOf(plan, tag); return { x: p.x + p.w / 2, y: p.y + p.h / 2 }; };
  assert.ok(at('N2').x > fr.plan.cx);
  assert.ok(at('N1').y < fr.plan.cy);
  assert.ok(at('N3').y > fr.plan.cy);
  assert.ok(at('N4').x < fr.plan.cx);
  const t = plan.filter((p) => p.type === 'text').map((p) => p.text);
  for (const s of ['0°', '90°', '180°', '270°', '135°', '45°', 'datum']) assert.ok(t.includes(s), s);
  const zero = plan.find((p) => p.type === 'text' && p.text === '0°' && p.bold);
  assert.ok(zero.y < fr.plan.cy - 1.5 * k);
  assert.ok(zero.x > ZONES.PLAN.x + ZONES.PLAN.w - 30, 'datum arrow at the plan top-right');
  assert.ok(plan.some((p) => p.type === 'polyline' && p.fill === PALETTE.green));
  const base = plan.find((p) => p.type === 'circle' && p.ref === 'N6' && p.dash !== null);
  const pp = planPoint(0.5, 45);
  approx(base.r, 100 / 2 / den); approx(base.cx, fr.plan.cx + pp.x * k); approx(base.cy, fr.plan.cy - pp.y * k);
  const shell = plan.find((p) => p.type === 'circle' && p.ref === 'view-plan');
  approx(shell.r, 1.5 * k); assert.equal(shell.fill, null);
});

test('front and side: dashes for the far half, ellipse widths, stub reach', () => {
  const m = mdl(3, 4, sixConns());
  const den = chooseScale(m).denominator, k = 1000 / den;
  const fr = viewFrames(m, den), v = viewPrims(m, den);
  const ell = (list, tag) => list.find((p) => p.type === 'ellipse' && p.ref === tag);
  assert.ok(ell(v.front, 'N1').dash);              // 0° is far in the front view
  assert.equal(ell(v.front, 'N3').dash, null);     // 180° is near
  approx(ell(v.front, 'N3').rx, 200 / 2 / den);
  approx(ell(v.front, 'N3').ry, 200 / 2 / den);
  assert.equal(ell(v.front, 'N3').fill, PALETTE.white);
  // 90° is on the silhouette, edge-on: a white stub box and a flange line, no face
  assert.equal(ell(v.front, 'N2'), undefined);
  const stub = v.front.find((p) => p.type === 'rect' && p.ref === 'N2' && !p.rx);
  assert.equal(stub.fill, PALETTE.white);
  approx(stub.x + stub.w, fr.front.cx + (1.5 + 0.15) * k);
  assert.ok(ell(v.side, 'N4').dash);               // 270° is far in the side view
  assert.equal(ell(v.side, 'N2').dash, null);      // 90° is near
  approx(ell(v.side, 'N2').rx, 100 / 2 / den);
  // base row: a stub below the floor of length projection / denominator
  const bs = v.front.find((p) => p.type === 'rect' && p.ref === 'N6' && !p.rx);
  approx(bs.y, fr.front.floorY); approx(bs.h, 200 / den);
});

test('tags: pills with green bold text; the front reads tag and height; one per view zone', () => {
  const m = mdl(3, 4, [...sixConns(), conn({ id: 'bad', dn: '' })]);
  const sh = buildSheet(m);
  for (const z of [ZONES.PLAN, ZONES.FRONT, ZONES.SIDE]) {
    const t = texts(sh).filter((p) => inZone(p, z));
    for (let i = 1; i <= 6; i++) {
      const tags = t.filter((p) => new RegExp(`^N${i}( |$)`).test(p.text));
      assert.equal(tags.length, 1, 'N' + i);
      assert.equal(tags[0].color, PALETTE.green);
      assert.equal(tags[0].bold, true);
    }
    assert.ok(!t.some((p) => /^N7/.test(p.text)));
    const pills = sh.pages[0].filter((p) => p.type === 'rect' && p.rx > 0 && inZone(p, z));
    assert.equal(pills.length, 6);
    for (const p of pills) { assert.equal(p.stroke, PALETTE.green); assert.equal(p.fill, PALETTE.white); assert.ok(p.rx > 0); }
  }
  const ft = texts(sh).filter((p) => inZone(p, ZONES.FRONT)).map((p) => p.text);
  assert.ok(ft.includes('N1 +1250') && ft.includes('N3 +3000') && ft.includes('N6'));
  const st = texts(sh).filter((p) => inZone(p, ZONES.SIDE)).map((p) => p.text);
  assert.ok(st.includes('N1') && !st.some((x) => /\+/.test(x)));
});

test('tags: pills do not overlap one another or the inside dimensions in the mock-up views', () => {
  const m = mockModel();
  const v = viewPrims(m, 50);
  for (const list of [v.front, v.side, v.plan]) {
    const pills = list.filter((p) => p.type === 'rect' && p.rx > 0);
    assert.equal(pills.length, 6);
    for (let i = 0; i < pills.length; i++) for (let j = i + 1; j < pills.length; j++) {
      const a = pills[i], b = pills[j];
      assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.ref} ${b.ref}`);
    }
  }
  const dimText = v.front.filter((p) => p.type === 'text' && /^(Freeboard|Ullage|Working|Submergence|Dead) \d+$/.test(p.text));
  assert.equal(dimText.length, 5);
  for (const p of v.front.filter((q) => q.type === 'rect' && q.rx > 0)) {
    for (const d of dimText) {
      const [[x0], [x1]] = ptsOf(d);
      const hit = x0 < p.x + p.w && x1 > p.x && d.y - 2 < p.y + p.h && d.y + 0.5 > p.y;
      assert.ok(!hit, `${p.ref} sits on ${d.text}`);
    }
  }
});

test('front view with volumes: water fills, TWL line, freeboard and ground hatch', () => {
  const m = mockModel();
  const den = 50, k = 1000 / den;
  const fr = viewFrames(m, den), v = viewPrims(m, den);
  const L = fr.front.cx - 2.5 * k, Rt = fr.front.cx + 2.5 * k, fl = fr.front.floorY, top = fl - m.tank.height * k;
  const lv = m.levels;
  const deep = v.front.find((p) => p.type === 'rect' && p.fill === PALETTE.waterDeep);
  approx(deep.y + deep.h, fl); approx(deep.y, fl - lv.mwl * k); approx(deep.x, L); approx(deep.w, 5 * k);
  const wet = v.front.find((p) => p.type === 'rect' && p.fill === PALETTE.water);
  approx(wet.y + wet.h, fl - lv.mwl * k); approx(wet.y, fl - lv.twl * k);
  const twl = v.front.find((p) => p.type === 'line' && p.stroke === PALETTE.green);
  approx(twl.y1, fl - lv.twl * k); approx(twl.y2, twl.y1); approx(twl.x1, L); approx(twl.x2, Rt);
  const ctrlY = fl - lv.controlling * k;
  const fb = v.front.filter((p) => p.type === 'line' && p.stroke === PALETTE.hatch && p.y2 <= ctrlY + 1e-6 && p.y1 <= ctrlY + 1e-6);
  assert.ok(fb.length > 10, 'freeboard hatch');
  for (const p of fb) {
    assert.ok(p.x1 >= L - 1e-9 && p.x1 <= Rt + 1e-9 && p.x2 >= L - 1e-9 && p.x2 <= Rt + 1e-9);
    assert.ok(p.y1 >= top - 1e-9 && p.y2 >= top - 1e-9 && p.y1 <= ctrlY + 1e-6 && p.y2 <= ctrlY + 1e-6);
  }
  const ground = v.front.filter((p) => p.type === 'line' && p.stroke === PALETTE.hatch && p.y1 >= fl - 1e-9 && p.y2 >= fl - 1e-9);
  assert.ok(ground.length > 10, 'ground hatch');
  assert.ok(ground.every((p) => p.y1 <= fl + 4 + 1e-9 && p.y2 <= fl + 4 + 1e-9));
  // the tank-tab hatch directions: freeboard "/" and ground "\"
  assert.ok(fb.every((p) => (p.x2 - p.x1) * (p.y2 - p.y1) < 0));
  assert.ok(ground.every((p) => (p.x2 - p.x1) * (p.y2 - p.y1) > 0));
  // the controlling level is a dashed lead line across the shell
  assert.ok(v.front.some((p) => p.type === 'line' && p.stroke === PALETTE.lead && Math.abs(p.y1 - ctrlY) < 1e-6 && p.dash));
  // plan and side interiors get the faint tint
  assert.equal(v.plan.find((p) => p.ref === 'view-plan' && p.type === 'circle').fill, PALETTE.waterFaint);
  assert.equal(v.side.find((p) => p.ref === 'view-side' && p.type === 'rect').fill, PALETTE.waterFaint);
  assert.ok(!v.side.some((p) => p.fill === PALETTE.water || p.fill === PALETTE.waterDeep));
});

test('front view: level column to the right of the shell, pushed apart; inside depth dims', () => {
  const m = mockModel();
  const fr = viewFrames(m, 50), v = viewPrims(m, 50);
  const Rt = fr.front.cx + 2.5 * 20;
  const col = ['+7200', '+6700', '+6386', '+1293', '+600'].map((s) => v.front.find((p) => p.type === 'text' && p.text === s));
  col.forEach((p, i) => assert.ok(p, 'level text ' + i));
  col.forEach((p) => assert.ok(p.x > Rt, p.text));
  for (let i = 1; i < col.length; i++) assert.ok(col[i].y - col[i - 1].y >= 3, `${col[i].text} vs ${col[i - 1].text}`);
  assert.equal(col[2].color, PALETTE.green);
  const names = v.front.filter((p) => p.type === 'text' && p.ref === 'level' && !/^\+/.test(p.text)).map((p) => p.text);
  assert.deepEqual(names, ['Top of tank', 'Controls: inlet', 'TWL', 'MWL', 'Outlet CL']);
  const t = v.front.filter((p) => p.type === 'text').map((p) => p.text);
  for (const s of ['Freeboard 500', 'Working 5093', '100.0 m³', 'Ullage 314', 'Submergence 693', 'Dead 600']) assert.ok(t.includes(s), s);
  const fb = v.front.find((p) => p.text === 'Freeboard 500');
  assert.ok(fb.x < fr.front.cx, 'inside, left');
  // crowded levels are pushed to at least 3 mm apart
  const crowd = mockModel();
  crowd.levels = { ...crowd.levels, twl: 6.0, controlling: 6.01 };
  const cv = viewPrims(crowd, 50).front.filter((p) => p.type === 'text' && /^\+\d+$/.test(p.text) && p.ref === 'level');
  assert.equal(cv.length, 5);
  for (let i = 1; i < cv.length; i++) assert.ok(cv[i].y - cv[i - 1].y >= 3);
});

test('show volumes off: no fills, no level column, no depth dims, no volumes table; back on restores them', () => {
  const m = mockModel();
  const off = { ...m, showVolumes: false };
  const sh = buildSheet(off);
  const prims = sh.pages.flat();
  assert.ok(!prims.some((p) => p.fill === PALETTE.water || p.fill === PALETTE.waterDeep || p.fill === PALETTE.waterFaint));
  const t = texts(sh).map((p) => p.text);
  assert.ok(!t.includes('Dead volume') && !t.includes('+6386') && !t.includes('+7200') && !t.includes('VOLUMES'));
  assert.ok(!t.some((x) => /^(Freeboard|Working|Ullage|Submergence|Dead) \d+$/.test(x)));
  assert.ok(!prims.some((p) => p.ref === 'level' || p.ref === 'band'));
  assert.ok(t.includes('NOTES') && t.includes('7200'), 'overall height dimension stays');
  assert.deepEqual(off.levels, m.levels, 'levels are untouched');
  const on = texts(buildSheet({ ...off, showVolumes: true })).map((p) => p.text);
  assert.ok(on.includes('Dead volume') && on.includes('+6386') && on.includes('+7200'));
  // a tank without levels never shows volumes either way
  assert.ok(!texts(buildSheet(mdl(3, 4, sixConns()))).some((p) => p.text === 'VOLUMES'));
  allInside(sh);
});

test('levels: levels at or past the top fold into the top row; zero levels are skipped', () => {
  const m = mdl(3, 4);
  m.levels = { datum: 0.6, datumLabel: 'Outlet inlet plane', mwl: 1, twl: 3, controlling: 3.5 };
  const lab = (mm) => viewPrims(mm, 25).front.filter((p) => p.ref === 'level' && p.type === 'text' && !/^\+/.test(p.text)).map((p) => p.text);
  assert.deepEqual(lab(m), ['Top of tank', 'Controlling level', 'TWL', 'MWL', 'Outlet inlet plane']);
  assert.deepEqual(lab({ ...m, levels: { ...m.levels, controlling: 4 } }), ['Top of tank', 'TWL', 'MWL', 'Outlet inlet plane']);
  assert.deepEqual(lab({ ...m, levels: { ...m.levels, datum: 0 } }), ['Top of tank', 'Controlling level', 'TWL', 'MWL']);
  // the overflow soffit controlling is named as such
  const o = mockModel();
  const ov = o.connections.find((c) => c.pulled === 'overflow');
  o.levels = { ...o.levels, controlling: ov.height + ov.dn / 2000 };
  assert.ok(viewPrims(o, 50).front.some((p) => p.text === 'Controls: overflow'));
});

test('front dimensions: overall height, diameter note under the view; side has neither', () => {
  const v = viewPrims(mdl(3, 4.85, sixConns()), 50);
  const t = v.front.filter((p) => p.type === 'text').map((p) => p.text);
  assert.ok(t.includes('4850') && t.includes('Ø 3000 internal · levels in mm above floor'));
  const side = v.side.filter((p) => p.type === 'text').map((p) => p.text);
  assert.ok(!side.includes('4850') && !side.some((x) => x.startsWith('Ø')));
});

test('views: titles with a green dot, only for a valid tank, and all primitives stay in their zone', () => {
  const m = pulled(mdl(3, 4, sixConns()));
  const sh = buildSheet(m);
  const t = texts(sh).map((p) => p.text);
  for (const s of ['PLAN · ROOF OMITTED', 'FRONT · FROM 180°', 'SIDE · FROM 90°']) {
    assert.ok(t.includes(s), s);
    const title = texts(sh).find((p) => p.text === s);
    assert.equal(title.bold, true); assert.ok(title.spacing > 0);
    const dot = sh.pages[0].find((p) => p.type === 'circle' && p.fill === PALETTE.green && Math.abs(p.cy - (title.y - 0.8)) < 1e-9 && p.cx < title.x && title.x - p.cx < 4);
    assert.ok(dot, 'dot for ' + s);
  }
  const den = sh.scale.denominator, v = viewPrims(m, den);
  for (const [name, z] of [['plan', ZONES.PLAN], ['front', ZONES.FRONT], ['side', ZONES.SIDE]]) {
    for (const p of v[name]) {
      const nums = Object.values(p).filter((x) => typeof x === 'number');
      assert.ok(nums.every(Number.isFinite), name);
      for (const [x, y] of ptsOf(p)) {
        assert.ok(x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h, `${name} ${p.type} ${p.text || p.ref} ${x},${y}`);
      }
    }
  }
  allInside(sh);
  const bad = buildSheet(mdl(NaN, 4, sixConns()));
  assert.ok(!bad.pages[0].some((p) => /^view-/.test(p.ref || '') || /^N\d$/.test(p.ref || '')));
});

test('views: the mock-up tank at every scale stays in its zones and inside the border', () => {
  const m = mockModel();
  for (const scale of ['auto', 50, 100, 200]) {
    const sh = buildSheet({ ...m, scale });
    const v = viewPrims(m, sh.scale.denominator);
    for (const [name, z] of [['plan', ZONES.PLAN], ['front', ZONES.FRONT], ['side', ZONES.SIDE]]) {
      for (const p of v[name]) for (const [x, y] of ptsOf(p)) {
        assert.ok(x >= z.x - 1e-9 && x <= z.x + z.w + 1e-9 && y >= z.y - 1e-9 && y <= z.y + z.h + 1e-9, `${scale} ${name} ${p.type} ${p.text || p.ref}`);
      }
    }
    allInside(sh);
  }
});

test('views: many connections and a non-standard scale stay finite and in zone', () => {
  const many = Array.from({ length: 12 }, (_, i) => conn({ id: 'c' + i, height: 0.3 + i * 0.3, angle: i * 30 }));
  allInside(buildSheet(mdl(3, 4, many)));
  const huge = buildSheet(mdl(60, 30, many));
  assert.ok(!huge.scale.standard);
  allInside(huge);
});

// ---- Vector PDF ----
function fakePdf() {
  const calls = [];
  const pdf = { calls };
  for (const n of ['setLineJoin', 'setDrawColor', 'setFillColor', 'setTextColor', 'setLineWidth', 'setLineDashPattern',
    'setFont', 'setFontSize', 'text', 'line', 'lines', 'circle', 'ellipse', 'rect', 'roundedRect', 'addPage']) {
    pdf[n] = (...a) => { calls.push([n, ...a]); return pdf; };
  }
  return pdf;
}
const without = (calls, ...names) => calls.filter((c) => !names.includes(c[0]));

test('pdf: dashed line sets the pattern, draws, then resets it', () => {
  const pdf = fakePdf();
  primitivesToPdf(pdf, [{ type: 'line', x1: 1, y1: 2, x2: 3, y2: 4, lw: 0.35, dash: [2, 1] }]);
  const c = without(pdf.calls, 'setLineJoin', 'setDrawColor', 'setLineWidth');
  assert.deepEqual(c, [['setLineDashPattern', [2, 1], 0], ['line', 1, 2, 3, 4], ['setLineDashPattern', [], 0]]);
  assert.ok(pdf.calls.some((c) => c[0] === 'setLineWidth' && c[1] === 0.35));
});

test('pdf: bold right-aligned text', () => {
  const pdf = fakePdf();
  primitivesToPdf(pdf, [{ type: 'text', x: 10, y: 20, text: 'Hi', size: 9, align: 'right', bold: true }]);
  assert.deepEqual(without(pdf.calls, 'setLineJoin', 'setTextColor'),
    [['setFont', 'helvetica', 'bold'], ['setFontSize', 9], ['text', 'Hi', 10, 20, { align: 'right' }]]);
});

test('pdf: rect style F without a line, FD with one, S unfilled', () => {
  const style = (p) => { const f = fakePdf(); primitivesToPdf(f, [p]); return f.calls.find((c) => c[0] === 'rect')?.[5]; };
  const r = { type: 'rect', x: 1, y: 2, w: 3, h: 4 };
  assert.equal(style({ ...r, fill: '#dbe0dd', lw: 0 }), 'F');
  assert.equal(style({ ...r, fill: '#dbe0dd', lw: 0.25 }), 'FD');
  assert.equal(style({ ...r, lw: 0.25 }), 'S');
});

test('pdf: lw 0 never draws a hairline; unfilled lw 0 draws nothing', () => {
  const f = fakePdf();
  primitivesToPdf(f, [{ type: 'rect', x: 1, y: 2, w: 3, h: 4, fill: '#eef1ef', lw: 0 }]);
  assert.ok(!f.calls.some((c) => c[0] === 'setLineWidth' || c[0] === 'setDrawColor'));
  assert.ok(f.calls.some((c) => c[0] === 'setFillColor' && c[1] === '#eef1ef'));
  const g = fakePdf();
  primitivesToPdf(g, [{ type: 'line', x1: 0, y1: 0, x2: 1, y2: 1, lw: 0 }, { type: 'circle', cx: 1, cy: 1, r: 1, lw: 0 }]);
  assert.ok(!g.calls.some((c) => ['line', 'circle'].includes(c[0])));
});

test('pdf: stroke, text colour (reset per text), rounded rect, letter spacing', () => {
  const f = fakePdf();
  primitivesToPdf(f, [
    { type: 'line', x1: 0, y1: 0, x2: 1, y2: 1, lw: 0.5, stroke: '#a8a29e' },
    { type: 'line', x1: 0, y1: 0, x2: 1, y2: 1, lw: 0.5 },
    { type: 'rect', x: 1, y: 2, w: 30, h: 8, rx: 1.5, fill: '#ffffff', lw: 0.25 },
    { type: 'text', x: 5, y: 6, text: 'A', size: 7, color: '#78716c', spacing: 0.4 },
    { type: 'text', x: 5, y: 6, text: 'B', size: 7 },
  ]);
  const draws = f.calls.filter((c) => c[0] === 'setDrawColor').map((c) => c[1]);
  assert.deepEqual(draws, ['#a8a29e', '#1c1917', '#1c1917']);
  assert.deepEqual(f.calls.find((c) => c[0] === 'roundedRect'), ['roundedRect', 1, 2, 30, 8, 1.5, 1.5, 'FD']);
  assert.ok(!f.calls.some((c) => c[0] === 'rect'));
  assert.deepEqual(f.calls.filter((c) => c[0] === 'setTextColor').map((c) => c[1]), ['#78716c', '#1c1917']);
  const t = f.calls.filter((c) => c[0] === 'text');
  assert.deepEqual(t[0], ['text', 'A', 5, 6, { align: 'left', charSpace: 0.4 }]);
  assert.deepEqual(t[1], ['text', 'B', 5, 6, { align: 'left' }]);
});

test('pdf: letter-spaced right and centre text shift the anchor (jsPDF ignores charSpace when aligning)', () => {
  const f = fakePdf();
  primitivesToPdf(f, [
    { type: 'text', x: 100, y: 5, text: 'ABCD', size: 7, align: 'right', spacing: 0.5 },
    { type: 'text', x: 100, y: 5, text: 'ABCD', size: 7, align: 'center', spacing: 0.5 },
  ]);
  const t = f.calls.filter((c) => c[0] === 'text');
  assert.deepEqual(t[0], ['text', 'ABCD', 98, 5, { align: 'right', charSpace: 0.5 }]);
  assert.deepEqual(t[1], ['text', 'ABCD', 99, 5, { align: 'center', charSpace: 0.5 }]);
});

test('pdf: filled ellipse, polyline and circle', () => {
  const f = fakePdf();
  primitivesToPdf(f, [
    { type: 'ellipse', cx: 10, cy: 20, rx: 5, ry: 2, fill: '#bbc4bf', lw: 0.25 },
    { type: 'ellipse', cx: 10, cy: 20, rx: 5, ry: 2, lw: 0.25 },
    { type: 'polyline', pts: [[0, 0], [4, 0], [4, 3]], closed: true, fill: '#dbe0dd', lw: 0 },
    { type: 'circle', cx: 1, cy: 2, r: 3, fill: '#fff', lw: 0 },
  ]);
  const e = f.calls.filter((c) => c[0] === 'ellipse');
  assert.deepEqual(e[0], ['ellipse', 10, 20, 5, 2, 'FD']);
  assert.deepEqual(e[1], ['ellipse', 10, 20, 5, 2, 'S']);
  assert.ok(f.calls.some((c) => c[0] === 'setFillColor' && c[1] === '#bbc4bf'));
  assert.deepEqual(f.calls.find((c) => c[0] === 'lines'), ['lines', [[4, 0], [0, 3]], 0, 0, [1, 1], 'F', true]);
  assert.deepEqual(f.calls.find((c) => c[0] === 'circle'), ['circle', 1, 2, 3, 'F']);
});

test('pdf: renderSheetPdf adds exactly one page for 40 connections, none for 12', () => {
  const created = [];
  class Fake { constructor(o) { created.push(o); Object.assign(this, fakePdf()); } }
  const mk = (n) => Array.from({ length: n }, (_, i) => conn({ id: 'c' + i }));
  const a = renderSheetPdf(Fake, mdl(3, 4, mk(40)));
  assert.equal(a.calls.filter((c) => c[0] === 'addPage').length, 1);
  assert.deepEqual(created[0], { orientation: 'landscape', unit: 'mm', format: 'a3' });
  const b = renderSheetPdf(Fake, mdl(3, 4, mk(12)));
  assert.equal(b.calls.filter((c) => c[0] === 'addPage').length, 0);
});

function loadJsPdf() {
  const src = fs.readFileSync(new URL('../assets/vendor/jspdf.umd.min.js', import.meta.url), 'utf8');
  const mod = { exports: {} };
  vm.runInThisContext('(function(module,exports,require){' + src + '\n})')(mod, mod.exports, () => ({}));
  return mod.exports.jsPDF;
}

test('pdf: real jsPDF makes an A3 landscape page carrying the stamp as text', () => {
  const pdf = renderSheetPdf(loadJsPdf(), mockModel());
  const out = pdf.output();
  assert.match(out, /MediaBox \[0 0 1190\.5\d* 841\.8\d*\]/);
  assert.ok(out.includes('NOT FOR CONSTRUCTION'));
});

// ---- Final fixes: stale pull, angle tidy-ups ----
test('pull sets pulledFrom; same input is not stale; changed volume is', () => {
  const { input, model } = pull({});
  assert.equal(model.pulledFrom, pullSignature(input));
  assert.equal(stalePull(model, tankIn({})), false);
  assert.equal(stalePull(model, tankIn({ workingVolume: 120 })), true);
  assert.equal(stalePull(model, null), false);
  assert.equal(stalePull(defaultModel(TODAY), tankIn({})), false);
  assert.equal(pullSignature(tankIn({ workingVolume: 100.00000001 })), pullSignature(tankIn({})));
});

test('restoreModel round trips pulledFrom and nulls it on old drawings', () => {
  const { model } = pull({});
  assert.equal(restoreModel(JSON.stringify(model), TODAY).pulledFrom, model.pulledFrom);
  const old = { ...model }; delete old.pulledFrom;
  assert.equal(restoreModel(JSON.stringify(old), TODAY).pulledFrom, null);
  assert.equal(restoreModel(JSON.stringify({ ...model, pulledFrom: 5 }), TODAY).pulledFrom, null);
});

test('fmtAngle: a value that rounds to 360 prints 0', () => {
  const c = conn({ service: 'Inlet', dn: 100, height: 1.5, angle: 359.96, projection: 150 });
  const S = ZONES.SCHEDULE;
  const sch = texts(buildSheet(mdl(3, 14, [c]))).filter((p) => inZone(p, S));
  assert.ok(!sch.some((p) => p.text === '360°'));
  assert.ok(sch.some((p) => p.text === '0°'));
});

test('checkDrawing: no angleNotSet for a centred base outlet', () => {
  const centred = { ...base('a', 150, 0, 0), pulled: 'outlet', angleSet: false };
  assert.deepEqual(kinds(withConns([centred])), []);
  const off = { ...base('b', 150, 0.5, 0), pulled: 'outlet', angleSet: false };
  assert.deepEqual(kinds(withConns([off])), ['angleNotSet']);
});
