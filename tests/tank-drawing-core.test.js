// tests/tank-drawing-core.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  A3, STANDARD_SCALES, STAMP, FIXED_NOTE, DEFAULT_PROJECTION_MM, PULL_DEFAULT_ANGLES,
  normaliseAngle, planPoint, projectShell, faceHalfWidth, tagFor, sheetText,
  defaultModel, newConnection, restoreModel, validConnection, checkDrawing, drawingFileName,
  pullFromTank, bands, ZONES, ANNOT, chooseScale, wrapText, buildSheet, viewFrames, viewPrims,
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

// ---- Task 4: sheet frame ----

const estW = (t, size) => t.length * 0.55 * size * 0.3528;
const conn = (over = {}) => ({ ...newConnection({ connections: [], tank: { height: 4 } }), ...over });
const mdl = (D, H, conns = []) => ({ ...defaultModel('2026-12-16'), tank: { diameter: D, height: H }, connections: conns });
const texts = (sheet) => sheet.pages.flat().filter((p) => p.type === 'text');
const inZone = (p, z) => (p.x ?? p.cx ?? p.x1) >= z.x - 1e-9 && (p.x ?? p.cx ?? p.x1) <= z.x + z.w + 1e-9
  && (p.y ?? p.cy ?? p.y1) >= z.y - 1e-9 && (p.y ?? p.cy ?? p.y1) <= z.y + z.h + 1e-9;

test('chooseScale: fits every view; standard means the next one up does not fit', () => {
  const a = 2 * ANNOT;
  for (const [D, H, base] of [[1, 1], [3, 4], [2, 12], [8, 3], [30, 10], [3, 4, true]]) {
    const conns = [conn({ dn: 150, projection: 150 })];
    if (base) conns.push(conn({ id: 'b', location: 'base', offset: 0, projection: 300 }));
    const m = mdl(D, H, conns);
    const { denominator: den, standard } = chooseScale(m);
    const plan = D * 1000 + 300, elH = H * 1000 + (base ? 300 : 0);
    const fits = (d) => plan / d + a <= ZONES.PLAN.w && plan / d + a <= ZONES.PLAN.h
      && plan / d + a <= ZONES.FRONT.w && plan / d + a <= ZONES.SIDE.w
      && elH / d + a <= ZONES.FRONT.h && elH / d + a <= ZONES.SIDE.h;
    assert.ok(fits(den), `${D}x${H} fits at 1:${den}`);
    if (standard) {
      assert.ok(STANDARD_SCALES.includes(den));
      const i = STANDARD_SCALES.indexOf(den);
      if (i > 0) assert.ok(!fits(STANDARD_SCALES[i - 1]));
    } else {
      assert.ok(Number.isInteger(den) && den > 200 && !fits(den - 1));
    }
  }
  assert.deepEqual(chooseScale(mdl(3, 4)), { denominator: 50, standard: true });
  const big = chooseScale(mdl(30, 10, [conn()]));
  assert.equal(big.standard, false);
  assert.ok(Number.isInteger(big.denominator));
  assert.deepEqual(chooseScale(mdl(NaN, 4)), { denominator: 50, standard: true });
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
  assert.ok(t.some((x) => x.includes('SCALE 1:') && x.includes('@ A3')));
  for (const v of ['Alpha WTW', 'P-123', 'AB', 'P01', '2026-12-16', 'Tank general arrangement']) {
    assert.ok(t.includes(v), v);
  }
  for (const h of ['Tag', 'Service', 'DN', 'Location', 'Height / offset (mm)', 'Angle (°)', 'Projection (mm)', 'Notes', 'No connections']) {
    assert.ok(t.includes(h), h);
  }
  assert.ok(!/ytl|wessex|harvey|hydrosizer/i.test(t.join('|')));
  assert.ok(sh.pages[0].some((p) => p.type === 'rect' && p.x === 10 && p.y === 10 && p.w === 400 && p.h === 277));
});

test('buildSheet: schedule rows, tags by position, whole-mm heights', () => {
  const conns = [];
  for (let i = 0; i < 6; i++) conns.push(conn({ id: 'c' + i, service: 'S' + i, height: 1.25, angle: i === 1 ? 22.5 : 135 }));
  const sh = buildSheet(mdl(3, 4, conns));
  const t = texts(sh).map((x) => x.text);
  const sch = texts(sh).filter((x) => inZone(x, ZONES.SCHEDULE)).map((x) => x.text);
  for (let i = 1; i <= 6; i++) assert.equal(sch.filter((x) => x === 'N' + i).length, 1);
  assert.equal(t.filter((x) => x === '1250').length, 6);
  assert.ok(t.includes('22.5') && t.includes('135') && t.includes('150') && t.includes('Shell'));
  assert.ok(!t.includes('No connections'));
  const base = buildSheet(mdl(3, 4, [conn({ location: 'base', offset: 0.5, angle: 90 })]));
  const bt = texts(base).map((x) => x.text);
  assert.ok(bt.includes('Base') && bt.includes('500'));
});

test('buildSheet: invalid rows skipped, tag by list index', () => {
  const sh = buildSheet(mdl(3, 4, [conn({ id: 'a' }), conn({ id: 'b', dn: '' }), conn({ id: 'c' })]));
  const t = texts(sh).map((x) => x.text);
  assert.ok(t.includes('N1') && t.includes('N3') && !t.includes('N2'));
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
  assert.ok(p2.filter((x) => x === 'Tag').length === 1);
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
  assert.ok(t.includes('Volume (m³)') && t.includes('Depth (mm)'));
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
  allInside(buildSheet(m));
  const sh = buildSheet({ ...m, notes: ('word '.repeat(50) + '\n').repeat(30) });
  allInside(sh);
});

test('buildSheet: every text is already sheetText', () => {
  const m = mdl(3, 4, [conn({ service: 'Inlet \u2014 \u201Cmain\u201D \u2103', notes: '\u2192 ok' })]);
  m.notes = 'Smart \u2019quotes\u2019';
  const sh = buildSheet(m);
  for (const p of texts(sh)) assert.equal(p.text, sheetText(p.text));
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

test('volumes table stays inside the INFO zone', () => {
  const m = mdl(4, 5);
  m.levels = { datum: 0.6, datumLabel: 'Outlet CL', mwl: 1, twl: 3, controlling: 3.5 };
  const I = ZONES.INFO;
  const inI = (x, y) => x >= I.x && x <= I.x + I.w && y >= I.y && y <= I.y + I.h;
  const prims = buildSheet(m).pages[0].filter((p) => p.x !== undefined || p.x1 !== undefined)
    .filter((p) => (p.x ?? p.x1) >= I.x && (p.x ?? p.x1) < I.x + I.w && (p.y ?? p.y1) < I.y + I.h && (p.y ?? p.y1) >= I.y && p.type !== 'line' || (p.type === 'line' && p.x1 > I.x && p.x1 < I.x + I.w && p.y1 >= I.y && p.y1 < I.y + I.h));
  assert.ok(prims.length > 10);
  for (const p of prims) {
    if (p.type === 'line') assert.ok(inI(p.x1, p.y1) && inI(p.x2, p.y2));
    else if (p.type === 'rect') assert.ok(inI(p.x, p.y) && inI(p.x + p.w, p.y + p.h));
    else if (p.type === 'text') {
      const w = estW(p.text, p.size);
      const [l, r] = p.align === 'center' ? [p.x - w / 2, p.x + w / 2] : [p.x, p.x + w];
      assert.ok(inI(l, p.y) && inI(r, p.y), p.text);
    }
  }
  const rect = prims.find((p) => p.type === 'rect');
  const maxX = Math.max(...prims.filter((p) => p.type === 'line').map((p) => p.x1));
  assert.ok(maxX <= rect.x + rect.w + 1e-9);
});

test('volumes table: last column is centred between its rule and the table edge', () => {
  const m = mdl(4, 5);
  m.levels = { datum: 0.6, datumLabel: 'Outlet CL', mwl: 1, twl: 3, controlling: 3.5 };
  const pg = buildSheet(m).pages[0];
  const head = pg.find((p) => p.type === 'text' && p.text === 'Volume (m³)');
  const rect = pg.find((p) => p.type === 'rect' && p.x > ZONES.INFO.x && p.x < ZONES.INFO.x + 10 && p.y < 40);
  const rules = pg.filter((p) => p.type === 'line' && p.x1 === p.x2 && p.x1 > rect.x && p.x1 < rect.x + rect.w
    && p.y1 === rect.y).map((p) => p.x1).sort((a, b) => a - b);
  assert.equal(rules.length, 4);
  approx(head.x, (rules[3] + rect.x + rect.w) / 2);
  assert.ok(rect.x + rect.w <= ZONES.INFO.x + ZONES.INFO.w);
});

// ---- Task 5: the three views and the level bands ----

const sixConns = () => [
  conn({ id: 'a', height: 1.25, angle: 0, dn: 150 }),
  conn({ id: 'b', height: 2.5, angle: 90, dn: 100 }),
  conn({ id: 'c', height: 3, angle: 180, dn: 200 }),
  conn({ id: 'd', height: 1, angle: 270, dn: 80 }),
  conn({ id: 'e', height: 2, angle: 135, dn: 100 }),
  conn({ id: 'f', location: 'base', offset: 0.5, angle: 45, dn: 100, projection: 200 }),
];
const pulled = (m) => { m.levels = { datum: 0.6, datumLabel: 'Outlet CL', mwl: 1, twl: 3.6, controlling: 3.6 }; return m; };
const tagText = (list, tag) => list.filter((p) => p.type === 'text' && p.text === tag);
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

test('viewFrames: shared centre and floor; views fit their zones with ANNOT', () => {
  const m = mdl(3, 4, sixConns());
  const den = chooseScale(m).denominator, k = 1000 / den;
  const fr = viewFrames(m, den);
  assert.equal(fr.plan.cx, fr.front.cx);
  assert.equal(fr.front.floorY, fr.side.floorY);
  const e = (3 / 2 + 0.15) * k;
  assert.ok(fr.plan.cx - e >= ZONES.PLAN.x + ANNOT && fr.plan.cx + e <= ZONES.PLAN.x + ZONES.PLAN.w - ANNOT);
  assert.ok(fr.plan.cy - e >= ZONES.PLAN.y + ANNOT - 1e-9 && fr.plan.cy + e <= ZONES.PLAN.y + ZONES.PLAN.h - ANNOT + 1e-9);
  const top = fr.front.floorY - 4 * k, bottom = fr.front.floorY + 200 / den;
  assert.ok(top >= ZONES.FRONT.y + ANNOT - 1e-9 && bottom <= ZONES.FRONT.y + ZONES.FRONT.h - ANNOT + 1e-9);
  assert.ok(fr.side.cx - e >= ZONES.SIDE.x + ANNOT && fr.side.cx + e <= ZONES.SIDE.x + ZONES.SIDE.w - ANNOT);
});

test('plan: tag bubbles by angle, datum arrow, cardinal labels, base circle', () => {
  const m = mdl(3, 4, sixConns());
  const den = chooseScale(m).denominator, k = 1000 / den;
  const fr = viewFrames(m, den), { plan } = viewPrims(m, den);
  const at = (tag) => plan.find((p) => p.type === 'circle' && p.ref === tag && p.r < 4 && p.dash === null);
  assert.ok(at('N2').cx > fr.plan.cx);
  assert.ok(at('N1').cy < fr.plan.cy);
  assert.ok(at('N3').cy > fr.plan.cy);
  assert.ok(at('N4').cx < fr.plan.cx);
  const t = plan.filter((p) => p.type === 'text').map((p) => p.text);
  for (const s of ['0°', '90°', '180°', '270°', '135°']) assert.ok(t.includes(s), s);
  const zero = plan.find((p) => p.type === 'text' && p.text === '0°' && p.bold);
  assert.ok(zero.y < fr.plan.cy - 1.5 * k);
  const base = plan.find((p) => p.type === 'circle' && p.ref === 'N6' && p.dash !== null);
  const pp = planPoint(0.5, 45);
  approx(base.r, 100 / 2 / den); approx(base.cx, fr.plan.cx + pp.x * k); approx(base.cy, fr.plan.cy - pp.y * k);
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
  assert.equal(ell(v.front, 'N2').dash, null);     // 90° is the silhouette, edge-on
  approx(ell(v.front, 'N2').rx, 0);
  const reach = Math.max(...v.front.filter((p) => p.type === 'line' && p.ref === 'N2' && p.lw === 0.35).flatMap((p) => [p.x1, p.x2]));
  approx(reach, fr.front.cx + (1.5 + 0.15) * k);
  assert.ok(ell(v.side, 'N4').dash);               // 270° is far in the side view
  assert.equal(ell(v.side, 'N2').dash, null);      // 90° is near
  approx(ell(v.side, 'N2').rx, 100 / 2 / den);
  // base row: a stub below the floor of length projection / denominator
  const stub = v.front.find((p) => p.type === 'line' && p.ref === 'N6' && p.x1 === p.x2 && p.y1 === fr.front.floorY);
  approx(stub.y2 - stub.y1, 200 / den);
});

test('every valid tag appears once per view zone; shell rows labelled with height', () => {
  const m = mdl(3, 4, [...sixConns(), conn({ id: 'bad', dn: '' })]);
  const sh = buildSheet(m);
  for (const z of [ZONES.PLAN, ZONES.FRONT, ZONES.SIDE]) {
    const t = texts(sh).filter((p) => inZone(p, z)).map((p) => p.text);
    for (let i = 1; i <= 6; i++) assert.equal(t.filter((x) => x === 'N' + i).length, 1, 'N' + i);
    assert.ok(!t.includes('N7'));
  }
  const ft = texts(sh).filter((p) => inZone(p, ZONES.FRONT)).map((p) => p.text);
  assert.ok(ft.includes('+1250') && ft.includes('+3000'));
});

test('levels: front only, chain lines, labels, tints; none when unpulled', () => {
  const m = pulled(mdl(3, 4, sixConns()));
  const den = chooseScale(m).denominator, k = 1000 / den;
  const fr = viewFrames(m, den), v = viewPrims(m, den);
  const lines = v.front.filter((p) => p.ref === 'level' && p.type === 'line');
  assert.equal(lines.length, 3); // Outlet CL, MWL, TWL (controlling = TWL)
  for (const l of lines) assert.deepEqual(l.dash, [6, 1, 1, 1]);
  const lab = v.front.filter((p) => p.ref === 'level' && p.type === 'text').map((p) => p.text);
  assert.deepEqual(lab.sort(), ['MWL +1000', 'Outlet CL +600', 'TWL +3600']);
  approx(lines.find((l) => l.y1 === fr.front.floorY - 3.6 * k).y1, fr.front.floorY - 3.6 * k);
  const tints = v.front.filter((p) => p.ref === 'band');
  assert.equal(tints.filter((p) => p.type === 'rect').length, bands(m.levels, m.tank).length);
  assert.ok(new Set(tints.filter((p) => p.type === 'rect').map((p) => p.fill)).size === bands(m.levels, m.tank).length);
  // tints are beneath the shell outline
  assert.ok(v.front.indexOf(tints[0]) < v.front.findIndex((p) => p.ref === 'view-front' && p.type === 'rect'));
  for (const list of [v.side, v.plan]) {
    assert.ok(!list.some((p) => p.ref === 'level' || p.ref === 'band'));
    assert.ok(!list.some((p) => p.type === 'text' && /volume|Submergence|Ullage|Freeboard|MWL|TWL/.test(p.text)));
  }
  const plain = viewPrims(mdl(3, 4, sixConns()), den);
  assert.ok(!plain.front.some((p) => p.ref === 'level' || p.ref === 'band'));
});

test('levels: distinct controlling level gets its own line; levels at or past the top are skipped', () => {
  const m = mdl(3, 4);
  m.levels = { datum: 0.6, datumLabel: 'Outlet inlet plane', mwl: 1, twl: 3, controlling: 3.5 };
  const lab = viewPrims(m, 25).front.filter((p) => p.ref === 'level' && p.type === 'text').map((p) => p.text);
  assert.ok(lab.includes('Outlet inlet plane +600') && lab.includes('Controlling level +3500'));
  m.levels.controlling = 4;
  const lab2 = viewPrims(m, 25).front.filter((p) => p.ref === 'level' && p.type === 'text').length;
  assert.equal(lab2, 3);
});

test('front dimensions: overall height and internal diameter', () => {
  const t = viewPrims(mdl(3, 4.85, sixConns()), 50).front.filter((p) => p.type === 'text').map((p) => p.text);
  assert.ok(t.includes('4850') && t.includes('ID 3000'));
  const side = viewPrims(mdl(3, 4.85, sixConns()), 50).side.filter((p) => p.type === 'text').map((p) => p.text);
  assert.ok(!side.includes('ID 3000') && !side.includes('4850'));
});

test('views: view titles, only for a valid tank, and all primitives stay in their zone', () => {
  const m = pulled(mdl(3, 4, sixConns()));
  const sh = buildSheet(m);
  const t = texts(sh).map((p) => p.text);
  for (const s of ['PLAN (ROOF OMITTED)', 'FRONT VIEW (FROM 180°)', 'SIDE VIEW (FROM 90°)']) assert.ok(t.includes(s), s);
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

test('views: many connections and a non-standard scale stay finite and in zone', () => {
  const many = Array.from({ length: 12 }, (_, i) => conn({ id: 'c' + i, height: 0.3 + i * 0.3, angle: i * 30 }));
  allInside(buildSheet(mdl(3, 4, many)));
  const huge = buildSheet(mdl(60, 30, many));
  assert.ok(!huge.scale.standard);
  allInside(huge);
});
