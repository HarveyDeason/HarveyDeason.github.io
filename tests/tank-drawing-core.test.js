// tests/tank-drawing-core.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  A3, STANDARD_SCALES, STAMP, FIXED_NOTE, DEFAULT_PROJECTION_MM, PULL_DEFAULT_ANGLES,
  normaliseAngle, planPoint, projectShell, faceHalfWidth, tagFor, sheetText,
  defaultModel, newConnection, restoreModel, validConnection, checkDrawing, drawingFileName,
  pullFromTank, bands,
} from '../assets/js/tank-drawing-core.js';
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
