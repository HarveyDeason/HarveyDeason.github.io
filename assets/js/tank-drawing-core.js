// assets/js/tank-drawing-core.js
// Pure geometry and text helpers for the HydroSizer "Drawings" tab (A3 tank
// drawing sheet). No DOM — everything here is node-testable.
// Spec: docs/superpowers/specs/2026-12-16-hydrosizer-drawings-design.md
//
// Angles: 0 at the top of the plan, clockwise looking down, 0 <= θ < 360.
// Front view: viewer at 180° looking towards 0°. Side view: viewer at 90°
// looking towards 270°.

export const A3 = { w: 420, h: 297, margin: 10 };
export const STANDARD_SCALES = [10, 20, 25, 50, 100, 200];
export const STAMP = 'INDICATIVE - FOR QUOTATION ONLY - NOT FOR CONSTRUCTION';
export const FIXED_NOTE =
  'ALL DIMENSIONS IN MILLIMETRES. HEIGHTS ARE ABOVE TANK FLOOR. DO NOT SCALE. DIMENSIONS ARE INTERNAL.';
export const DEFAULT_PROJECTION_MM = 150;
export const PULL_DEFAULT_ANGLES = { inlet: 0, outlet: 180, overflow: 90 };

const EDGE_TOL = 1e-9;

// Non-finite input degrades to 0 so no exported function returns NaN.
function num(x) { const n = Number(x); return Number.isFinite(n) ? n : 0; }
const rad = (deg) => deg * Math.PI / 180;

/** Normalise to 0 <= θ < 360; non-finite becomes 0. */
export function normaliseAngle(deg) {
  const d = num(deg);
  const n = ((d % 360) + 360) % 360;
  return n === 0 ? 0 : n; // folds -0 into 0
}

/** Plan position in model metres: x east/right, y north/up. */
export function planPoint(r, deg) {
  const t = rad(normaliseAngle(deg));
  return { x: num(r) * Math.sin(t), y: num(r) * Math.cos(t) };
}

/**
 * Where a shell point at angle `deg` sits in an elevation.
 * view 'front': x = R·sinθ, near when cosθ < 0. view 'side': x = R·cosθ,
 * near when sinθ > 0. side is 'edge' on the silhouette.
 */
export function projectShell(view, r, deg) {
  const t = rad(normaliseAngle(deg));
  const R = num(r);
  const front = view === 'front';
  const x = front ? R * Math.sin(t) : R * Math.cos(t);
  const depth = front ? -Math.cos(t) : Math.sin(t); // > 0 is towards the viewer
  const side = Math.abs(depth) <= EDGE_TOL ? 'edge' : depth > 0 ? 'near' : 'far';
  return { x, side };
}

/** Half the apparent width (mm) of a connection face seen in the given view. */
export function faceHalfWidth(view, dnMm, deg) {
  const t = rad(normaliseAngle(deg));
  const c = view === 'front' ? Math.abs(Math.cos(t)) : Math.abs(Math.sin(t));
  return (num(dnMm) / 2) * (c <= EDGE_TOL ? 0 : c);
}

/** Nozzle tag for a zero-based index: 0 → 'N1'. */
export function tagFor(index) { return 'N' + (Math.trunc(num(index)) + 1); }

/** Make text safe for the standard PDF fonts (Latin-1): map, then drop the rest. */
export function sheetText(s) {
  if (s == null) return '';
  return String(s)
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/℄/g, 'CL')
    .replace(/[^\u0000-\u00FF]/g, '');
}

// ---- Model, persistence, validation, checks ----

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const isStr = (x) => typeof x === 'string';
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const PULLED = ['inlet', 'outlet', 'overflow'];
const DATUM_LABELS = ['Outlet CL', 'Outlet inlet plane'];

export function defaultModel(todayIso) {
  return {
    title: {
      projectName: '', projectNumber: '', revision: 'P01', drawnBy: '',
      date: todayIso, drawingTitle: 'Tank general arrangement',
    },
    tank: { diameter: 3, height: 3 },
    connections: [],
    levels: null,
    notes: '',
  };
}

function uniqueId(connections) {
  const used = new Set(connections.map((c) => c.id));
  let n = connections.length + 1;
  while (used.has('c' + n)) n++;
  return 'c' + n;
}

export function newConnection(model) {
  const conns = (model && model.connections) || [];
  const h = model && model.tank ? num(model.tank.height) : 0;
  return {
    id: uniqueId(conns), service: '', location: 'shell', dn: 100, height: h / 2, offset: 0,
    angle: 0, projection: DEFAULT_PROJECTION_MM, notes: '', pulled: null, angleSet: true,
  };
}

function restoreConnection(raw, soFar, tank) {
  const d = newConnection({ connections: soFar, tank });
  if (!isObj(raw)) return null;
  const c = {
    id: isStr(raw.id) && raw.id && !soFar.some((x) => x.id === raw.id) ? raw.id : d.id,
    service: isStr(raw.service) ? raw.service : d.service,
    location: raw.location === 'shell' || raw.location === 'base' ? raw.location : d.location,
    dn: isNum(raw.dn) ? raw.dn : d.dn,
    height: isNum(raw.height) ? raw.height : d.height,
    offset: isNum(raw.offset) ? raw.offset : d.offset,
    angle: isNum(raw.angle) ? raw.angle : d.angle,
    projection: isNum(raw.projection) ? raw.projection : d.projection,
    notes: isStr(raw.notes) ? raw.notes : d.notes,
    pulled: PULLED.includes(raw.pulled) ? raw.pulled : null,
    angleSet: typeof raw.angleSet === 'boolean' ? raw.angleSet : d.angleSet,
  };
  return c;
}

/** Rebuild a model from the raw stored string; never throws. */
export function restoreModel(json, todayIso) {
  const m = defaultModel(todayIso);
  let raw;
  try { raw = JSON.parse(json); } catch (e) { return m; }
  if (!isObj(raw)) return m;
  if (isObj(raw.title)) {
    for (const k of Object.keys(m.title)) if (isStr(raw.title[k])) m.title[k] = raw.title[k];
  }
  if (isObj(raw.tank)) {
    if (isNum(raw.tank.diameter)) m.tank.diameter = raw.tank.diameter;
    if (isNum(raw.tank.height)) m.tank.height = raw.tank.height;
  }
  if (Array.isArray(raw.connections)) {
    for (const rc of raw.connections) {
      const c = restoreConnection(rc, m.connections, m.tank);
      if (c) m.connections.push(c);
    }
  }
  const lv = raw.levels;
  if (isObj(lv) && ['datum', 'mwl', 'twl', 'controlling'].every((k) => isNum(lv[k]))) {
    m.levels = {
      datum: lv.datum,
      datumLabel: DATUM_LABELS.includes(lv.datumLabel) ? lv.datumLabel : DATUM_LABELS[0],
      mwl: lv.mwl, twl: lv.twl, controlling: lv.controlling,
    };
  }
  if (isStr(raw.notes)) m.notes = raw.notes;
  return m;
}

/** Names of the fields of a connection row that are not usable numbers. */
export function validConnection(c) {
  const bad = [];
  if (!isNum(c.dn) || !(c.dn > 0)) bad.push('dn');
  if (c.location === 'base') {
    if (!isNum(c.offset) || c.offset < 0) bad.push('offset');
  } else if (!isNum(c.height)) bad.push('height');
  if (!isNum(c.projection) || c.projection < 0) bad.push('projection');
  if (!isNum(c.angle)) bad.push('angle');
  return bad;
}

/** Problems with the drawing; invalid rows are skipped. */
export function checkDrawing(model) {
  const issues = [];
  const R = num(model.tank.diameter) / 2;
  const H = num(model.tank.height);
  const rows = model.connections.filter((c) => validConnection(c).length === 0);

  for (const c of rows) {
    const r = c.dn / 2000;
    if (c.location === 'shell') {
      if (c.height + r > H) issues.push({ kind: 'aboveTop', ids: [c.id] });
      if (c.height - r < 0) issues.push({ kind: 'belowFloor', ids: [c.id] });
    } else if (c.offset + r > R) {
      issues.push({ kind: 'outsideBase', ids: [c.id] });
    }
    if (c.pulled && c.angleSet === false) issues.push({ kind: 'angleNotSet', ids: [c.id] });
  }

  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i], b = rows[j];
      if (a.location !== b.location) continue;
      const reach = (a.dn + b.dn) / 2000;
      let dist;
      if (a.location === 'shell') {
        const diff = Math.abs(normaliseAngle(a.angle) - normaliseAngle(b.angle));
        dist = Math.hypot(R * rad(Math.min(diff, 360 - diff)), a.height - b.height);
      } else {
        const p = planPoint(a.offset, a.angle), q = planPoint(b.offset, b.angle);
        dist = Math.hypot(p.x - q.x, p.y - q.y);
      }
      if (dist < reach) issues.push({ kind: 'clash', ids: [a.id, b.id] });
    }
  }

  if (model.levels && isNum(model.levels.controlling) && model.levels.controlling > H) {
    issues.push({ kind: 'levelAboveTop', ids: [] });
  }
  return issues;
}

/** PDF file name: projectNumber_drawingTitle_revision.pdf, illegal characters tidied. */
export function drawingFileName(title, todayIso) {
  const t = title || {};
  const clean = (s) => String(s == null ? '' : s)
    .replace(/\s*[\\/:*?"<>|][\s\\/:*?"<>|]*/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:- )+|(?: -)+$/g, '')
    .trim();
  const parts = [t.projectNumber, t.drawingTitle, t.revision].map(clean).filter(Boolean);
  return parts.length ? parts.join('_') + '.pdf' : `HydroSizer_Drawing_${todayIso}.pdf`;
}

// ---- Pull from Tank sizing, level bands ----

const PULL_SERVICE = { inlet: 'Inlet', outlet: 'Outlet', overflow: 'Overflow' };

/**
 * Build a drawing model from the Tank sizing inputs and calcTank result.
 * With `existing`, keeps hand-added rows and the user's edits on pulled rows.
 */
export function pullFromTank(tankInput, tankResult, existing, todayIso) {
  if (!tankResult || tankResult.ok !== true) throw new Error('Fix the Tank sizing inputs first.');
  const base = existing || defaultModel(todayIso);
  const model = {
    title: { ...base.title },
    tank: { diameter: num(tankInput.tankDiameter), height: num(tankResult.top) },
    connections: [],
    levels: null,
    notes: base.notes,
  };
  const old = (kind) => (existing ? existing.connections.find((c) => c.pulled === kind) : null) || null;
  const mk = (kind, location, dn, height) => {
    const prev = old(kind);
    const c = {
      id: 'pull-' + kind,
      service: prev ? prev.service : PULL_SERVICE[kind],
      location,
      dn: num(dn),
      height: num(height),
      offset: prev && prev.location === 'base' && location === 'base' ? prev.offset : 0,
      angle: prev ? prev.angle : PULL_DEFAULT_ANGLES[kind],
      projection: prev ? prev.projection : DEFAULT_PROJECTION_MM,
      notes: prev ? prev.notes : '',
      pulled: kind,
      angleSet: prev ? prev.angleSet : false,
    };
    model.connections.push(c);
  };

  const inlet = tankInput.inlet || {};
  const outlet = tankInput.outlet || {};
  const overflow = tankInput.overflow || {};
  mk('inlet', 'shell', inlet.dn, num(inlet.invert) + num(inlet.dn) / 2000);
  const vertical = outlet.orientation === 'vertical';
  mk('outlet', vertical ? 'base' : 'shell', outlet.dn, outlet.datumHeight);
  if (overflow.on) mk('overflow', 'shell', overflow.dn, num(tankResult.twl) + num(overflow.dn) / 2000);

  if (existing) {
    for (const c of existing.connections) if (!c.pulled) model.connections.push({ ...c });
  }

  model.levels = {
    datum: num(tankResult.datum),
    datumLabel: vertical ? 'Outlet inlet plane' : 'Outlet CL',
    mwl: num(tankResult.mwl),
    twl: num(tankResult.twl),
    controlling: num(tankResult.controllingLevel),
  };
  return model;
}

/** The five internal level bands, floor up; zero or negative depth is omitted. */
export function bands(levels, tank) {
  if (!levels) return [];
  const d = num(tank && tank.diameter);
  const area = d > 0 ? Math.PI * d * d / 4 : 0;
  const H = num(tank && tank.height);
  const spec = [
    ['Dead volume', 0, levels.datum],
    ['Submergence', levels.datum, levels.mwl],
    ['Working volume', levels.mwl, levels.twl],
    ['Ullage', levels.twl, levels.controlling],
    ['Freeboard', levels.controlling, H],
  ];
  const out = [];
  for (const [name, a, b] of spec) {
    const from = num(a), to = Math.min(num(b), H), depth = to - from;
    if (!(depth > 1e-9)) continue;
    out.push({ name, from, to, depth, volume: area * depth });
  }
  return out;
}
