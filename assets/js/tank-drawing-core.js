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
    scale: 'auto',
    showVolumes: true,
    pulledFrom: null,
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
  if (raw.scale === 'auto' || (isNum(raw.scale) && STANDARD_SCALES.includes(raw.scale))) m.scale = raw.scale;
  if (typeof raw.showVolumes === 'boolean') m.showVolumes = raw.showVolumes;
  m.pulledFrom = isStr(raw.pulledFrom) ? raw.pulledFrom : null;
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
    if (c.pulled && c.angleSet === false && !(c.location === 'base' && c.offset === 0)) issues.push({ kind: 'angleNotSet', ids: [c.id] });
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

function sigRound(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Number(v.toPrecision(6)) : null;
  if (Array.isArray(v)) return v.map(sigRound);
  if (isObj(v)) {
    const o = {};
    for (const k of Object.keys(v).sort()) o[k] = sigRound(v[k]);
    return o;
  }
  return v === undefined ? null : v;
}

/** Stable string of the Tank sizing inputs a pull was made from (sorted keys, 6 s.f.). */
export function pullSignature(tankInput) {
  return JSON.stringify(sigRound(tankInput || {}));
}

/** True when the drawing was pulled from Tank sizing and those inputs have since changed. */
export function stalePull(model, currentTankInput) {
  return !!(model && model.levels && model.pulledFrom && currentTankInput
    && pullSignature(currentTankInput) !== model.pulledFrom);
}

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
    scale: base.scale === undefined ? 'auto' : base.scale,
    showVolumes: base.showVolumes !== false,
    pulledFrom: pullSignature(tankInput),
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


// ---- Sheet frame: palette, zones, scale, schedule, volumes, notes, title block, pages ----
// Look: the approved mock-up (docs/superpowers/specs/2026-12-16-hydrosizer-drawings-mockup.svg),
// which follows the Tank sizing tab's elevation. Colours are the site's light-mode tokens, fixed.
//
// Primitive extensions (renderers must honour them): optional `stroke` ('#rrggbb', default ink) on
// every drawn primitive; `rx` on rect; `color` and `spacing` (letter spacing, mm) on text; `fill`
// on ellipse too. `lw: 0` means "no outline" (a pure fill). Fills are solid hex, never opacity.

export const PALETTE = {
  ink: '#1c1917', muted: '#78716c', rule: '#e7e5e4', hatch: '#d6d3d1', lead: '#a8a29e',
  green: '#1d3a2b', water: '#dbe0dd', waterDeep: '#bbc4bf', waterFaint: '#eef1ef', white: '#ffffff',
};
const C = PALETTE;

export const ZONES = {
  PLAN: { x: 10, y: 10, w: 160, h: 117 },
  INFO: { x: 170, y: 10, w: 130, h: 117 },
  FRONT: { x: 10, y: 127, w: 160, h: 160 },
  SIDE: { x: 170, y: 127, w: 130, h: 160 },
  SCHEDULE: { x: 300, y: 10, w: 110, h: 216 },
  TITLE: { x: 300, y: 226, w: 110, h: 61 },
};
// Annotation margins per view (sheet mm). The front and side bottom margin also grows with the
// base projection: see annotFor().
export const ANNOT = {
  plan: { left: 5, right: 5, top: 5, bottom: 5 },
  front: { left: 14, right: 42, top: 4, bottomMin: 12 },
  side: { left: 8, right: 8, top: 4, bottomMin: 12 },
};

const PT_MM = 0.3528;
const CHAR_EM = 0.55; // average glyph width in em; the estimate used for all layout
const estWidth = (text, sizePt, spacing = 0) => String(text).length * (CHAR_EM * sizePt * PT_MM + spacing);
const toPt = (mm) => mm / PT_MM;
const capH = (pt) => pt * PT_MM * 0.72;

/** Greedy word wrap using the average-glyph estimate; over-long words are hard-broken. */
export function wrapText(s, sizePt, widthMm) {
  const words = sheetText(s).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const charW = CHAR_EM * num(sizePt) * PT_MM;
  const max = Math.max(1, Math.floor(num(widthMm) / (charW || 1) - 1e-9));
  const lines = [];
  let cur = '';
  for (let w of words) {
    while (w.length > max) {
      if (cur) { lines.push(cur); cur = ''; }
      lines.push(w.slice(0, max));
      w = w.slice(max);
    }
    if (!cur) cur = w;
    else if (cur.length + 1 + w.length <= max) cur += ' ' + w;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

function maxCharsFor(sizePt, widthMm) {
  return Math.max(1, Math.floor(num(widthMm) / (CHAR_EM * sizePt * PT_MM) - 1e-9));
}

/** Largest listed size at which text wraps within maxLines; else the smallest, truncated with '...'. */
function fitLines(text, widthMm, maxLines, sizes) {
  for (const size of sizes) {
    const lines = wrapText(text, size, widthMm);
    if (lines.length <= maxLines) return { size, lines };
  }
  const size = sizes[sizes.length - 1];
  const lines = wrapText(text, size, widthMm).slice(0, maxLines);
  const last = lines.length - 1;
  const m = maxCharsFor(size, widthMm);
  lines[last] = lines[last].slice(0, Math.max(0, Math.min(lines[last].length, m - 3))) + '...';
  return { size, lines };
}

function validTank(model) {
  const t = model.tank || {};
  return Number.isFinite(t.diameter) && t.diameter > 0 && Number.isFinite(t.height) && t.height > 0;
}

function validRows(model) {
  return model.connections.filter((c) => validConnection(c).length === 0);
}

/** Largest projection (mm) of the valid shell rows and of the valid base rows. */
function projections(model) {
  const rows = validRows(model);
  const max = (loc) => Math.max(0, ...rows.filter((c) => c.location === loc).map((c) => c.projection));
  return { shell: max('shell'), base: max('base') };
}

/** Per-view annotation margins at a scale: the bottom grows with the base projection. */
export function annotFor(model, denominator) {
  const bp = projections(model).base / (num(denominator) || 1);
  const bottom = Math.max(ANNOT.front.bottomMin, bp + 8);
  return {
    plan: { ...ANNOT.plan },
    front: { left: ANNOT.front.left, right: ANNOT.front.right, top: ANNOT.front.top, bottom },
    side: { left: ANNOT.side.left, right: ANNOT.side.right, top: ANNOT.side.top, bottom },
  };
}

/** Shared x of the plan and front centres: the middle of the front's free band. */
const frontCx = () => ZONES.FRONT.x + ANNOT.front.left
  + (ZONES.FRONT.w - ANNOT.front.left - ANNOT.front.right) / 2;

/** Do the three views fit their zones (with their annotation margins) at 1:denominator? */
export function scaleFits(model, denominator) {
  if (!validTank(model)) return true;
  const den = num(denominator);
  if (!(den > 0)) return false;
  const eps = 1e-6;
  const { shell } = projections(model);
  const D = model.tank.diameter * 1000, H = model.tank.height * 1000;
  const A = annotFor(model, den);
  const Rs = D / 2 / den, E = (D / 2 + shell) / den; // shell radius, and radius with stubs, on the sheet
  const cx = frontCx();
  const planOk = E <= cx - (ZONES.PLAN.x + A.plan.left) + eps
    && E <= ZONES.PLAN.x + ZONES.PLAN.w - A.plan.right - cx + eps
    && 2 * E <= ZONES.PLAN.h - A.plan.top - A.plan.bottom + eps;
  const frontOk = 2 * Rs <= ZONES.FRONT.w - A.front.left - A.front.right + eps
    && H / den <= ZONES.FRONT.h - A.front.top - A.front.bottom + eps;
  const sideOk = 2 * E <= ZONES.SIDE.w - A.side.left - A.side.right + eps
    && H / den <= ZONES.SIDE.h - A.side.top - A.side.bottom + eps;
  return planOk && frontOk && sideOk;
}

/**
 * The scale in use. A chosen standard scale that fits wins; one that no longer fits falls back to
 * Auto with fallback:true. Auto is the largest standard scale that fits (smallest denominator),
 * else the smallest whole denominator that fits (standard:false).
 */
export function chooseScale(model) {
  if (!validTank(model)) return { denominator: 50, standard: true, fallback: false };
  const want = model.scale;
  const requested = typeof want === 'number' && STANDARD_SCALES.includes(want);
  if (requested && scaleFits(model, want)) return { denominator: want, standard: true, fallback: false };
  const fallback = typeof want === 'number' && Number.isFinite(want) && want !== 'auto';
  for (const den of STANDARD_SCALES) if (scaleFits(model, den)) return { denominator: den, standard: true, fallback };
  let lo = STANDARD_SCALES[STANDARD_SCALES.length - 1], hi = lo + 1; // lo does not fit
  while (!scaleFits(model, hi) && hi < 1e15) { lo = hi; hi *= 2; }
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (scaleFits(model, mid)) hi = mid; else lo = mid;
  }
  return { denominator: hi, standard: false, fallback };
}

// -- primitive helpers --
const withStroke = (p, stroke) => { if (stroke) p.stroke = stroke; return p; };
const pLine = (x1, y1, x2, y2, lw, dash = null, stroke) =>
  withStroke({ type: 'line', x1, y1, x2, y2, lw, dash }, stroke);
function pRect(x, y, w, h, lw, o = {}) {
  const p = { type: 'rect', x, y, w, h, lw, dash: o.dash || null, fill: o.fill || null };
  if (o.rx) p.rx = o.rx;
  return withStroke(p, o.stroke);
}
function pText(x, y, text, size, align = 'left', bold = false, color, spacing) {
  const p = { type: 'text', x, y, text: sheetText(text), size, align, bold };
  if (color) p.color = color;
  if (spacing) p.spacing = spacing;
  return p;
}
const pDot = (cx, cy) => ({ type: 'circle', cx, cy, r: 0.9, lw: 0, dash: null, fill: C.green });
const oneLine = (s) => sheetText(s).replace(/\s+/g, ' ').trim();
const withRef = (p, ref) => (ref ? { ...p, ref } : p);

// Text styles from the mock-up (sizes there are SVG px = mm).
const S = {
  t: { mm: 2.5 },
  m: { mm: 2.2, color: C.muted },
  h: { mm: 2.1, color: C.muted, bold: true, spacing: 0.25 },
  v: { mm: 2.4, bold: true },
};
const sText = (x, y, text, st, align = 'left', over = {}) => {
  const o = { ...st, ...over };
  return pText(x, y, text, toPt(o.mm), align, !!o.bold, o.color, o.spacing);
};
/** Section heading: a green dot and spaced bold small caps. */
function heading(out, x, y, label) {
  out.push(pDot(x - 2.5, y - 0.8), sText(x, y, label, S.h));
}

/** Clipped hatch segments in absolute sheet coordinates. dir '/' (x+y=c) or '\' (x-y=c). */
function hatchLines(x0, y0, x1, y1, pitch, dir, lw, stroke, ref) {
  const out = [];
  if (!(x1 - x0 > 1e-6) || !(y1 - y0 > 1e-6)) return out;
  const step = pitch * Math.SQRT2;
  const lo = dir === '/' ? x0 + y0 : x0 - y1, hi = dir === '/' ? x1 + y1 : x1 - y0;
  for (let n = Math.ceil(lo / step + 1e-9); n * step < hi - 1e-9; n++) {
    const c = n * step;
    let a, b;
    if (dir === '/') {
      const xa = Math.max(x0, c - y1), xb = Math.min(x1, c - y0);
      if (!(xb - xa > 1e-6)) continue;
      a = [xa, c - xa]; b = [xb, c - xb];
    } else {
      const xa = Math.max(x0, c + y0), xb = Math.min(x1, c + y1);
      if (!(xb - xa > 1e-6)) continue;
      a = [xa, xa - c]; b = [xb, xb - c];
    }
    out.push(withRef(pLine(a[0], a[1], b[0], b[1], lw, null, stroke), ref));
  }
  return out;
}

const DASH_CL = [4, 1, 0.8, 1];
const DASH_HID = [1.2, 0.8];
const DASH_LEAD = [1, 0.7];

// -- frame --
function framePrims(pageNo) {
  const m = A3.margin, x = ZONES.SCHEDULE.x;
  const out = [pRect(m, m, A3.w - 2 * m, A3.h - 2 * m, 0.5)];
  out.push(pLine(x, m, x, A3.h - m, 0.25, null, C.rule));
  if (pageNo === 0) {
    out.push(pLine(ZONES.INFO.x, m, ZONES.INFO.x, A3.h - m, 0.25, null, C.rule));
    out.push(pLine(m, ZONES.FRONT.y, x, ZONES.FRONT.y, 0.25, null, C.rule));
  }
  return out;
}

// -- title block --
function titleBlockPrims(model, scale, pageNo, pageCount) {
  const T = ZONES.TITLE, t = model.title || {};
  const x0 = T.x, y0 = T.y, W = T.w;
  const out = [];
  out.push(pRect(x0, y0, W, 9, 0, { fill: C.green }));
  out.push(pText(x0 + W / 2, y0 + 5.6, STAMP, toPt(2.35), 'center', true, C.white, 0.15));
  out.push(pLine(x0, y0, x0 + W, y0, 0.35));
  const hr = (y) => out.push(pLine(x0, y, x0 + W, y, 0.25, null, C.rule));
  const label = (x, y, s) => out.push(sText(x, y, s, S.h, 'left', { mm: 1.8 }));
  const value = (x, y, text, width, sizesMm, over = {}) => {
    const f = fitLines(oneLine(text), width, 1, sizesMm.map(toPt));
    f.lines.forEach((ln) => out.push(pText(x, y, ln, f.size, 'left', !!over.bold, over.color)));
  };
  label(x0 + 4, y0 + 13.5, 'PROJECT');
  value(x0 + 4, y0 + 17.4, t.projectName, W - 8, [2.9, 2.7, 2.5, 2.3, 2.1, 1.8], { bold: true });
  hr(y0 + 20);
  label(x0 + 4, y0 + 23.5, 'TITLE');
  value(x0 + 4, y0 + 27.4, t.drawingTitle, W - 8, [2.7, 2.5, 2.3, 2.1, 1.8]);
  hr(y0 + 30);
  const small = [2.5, 2.3, 2.1, 1.9, 1.7];
  label(x0 + 4, y0 + 33.5, 'PROJECT NO.'); value(x0 + 4, y0 + 37.2, t.projectNumber, 30, small);
  label(x0 + 40, y0 + 33.5, 'DRAWN'); value(x0 + 40, y0 + 37.2, t.drawnBy, 30, small);
  label(x0 + 76, y0 + 33.5, 'DATE'); value(x0 + 76, y0 + 37.2, t.date, 30, small);
  hr(y0 + 40);
  out.push(pLine(x0 + 36, y0 + 30, x0 + 36, y0 + T.h, 0.25, null, C.rule));
  out.push(pLine(x0 + 72, y0 + 30, x0 + 72, y0 + T.h, 0.25, null, C.rule));
  label(x0 + 4, y0 + 44, 'REV');
  value(x0 + 4, y0 + 50, t.revision, 30, [4, 3.6, 3.2, 2.8, 2.4, 2], { bold: true, color: C.green });
  label(x0 + 40, y0 + 44, 'SCALE');
  out.push(sText(x0 + 40, y0 + 50, `1:${scale.denominator} @ A3`, S.v, 'left', { mm: 3.2 }));
  if (pageCount > 1) out.push(sText(x0 + 40, y0 + 55.5, `Sheet ${pageNo + 1} of ${pageCount}`, S.m, 'left', { mm: 1.8 }));
  label(x0 + 76, y0 + 44, 'PROJECTION');
  // third-angle symbol: truncated cone (tall side left), then its end view
  const ay = y0 + 51.5;
  out.push({ type: 'polyline', pts: [[x0 + 78, ay - 4], [x0 + 86, ay - 2], [x0 + 86, ay + 2], [x0 + 78, ay + 4]],
    closed: true, lw: 0.3, dash: null, fill: null });
  out.push({ type: 'circle', cx: x0 + 97, cy: ay, r: 4, lw: 0.3, dash: null, fill: null });
  out.push({ type: 'circle', cx: x0 + 97, cy: ay, r: 2, lw: 0.3, dash: null, fill: null });
  out.push(pLine(x0 + 76, ay, x0 + 103, ay, 0.25, DASH_CL, C.hatch));
  out.push(sText(x0 + 76, y0 + 59, 'Third angle', S.m, 'left', { mm: 1.8 }));
  return out;
}

// -- connection schedule --
const SCH = { dotY: 18.3, headY: 25, ruleY: 26.5, rowTop: 27, rowMin: 6, maxLines: 6, noteRoom: 7 };
const SCH_COLS = [
  { head: 'TAG', x: 4.5 },
  { head: 'SERVICE', x: 14, align: 'left', w: 17 },
  { head: 'DN', x: 37, align: 'right', w: 6, num: true },
  { head: 'LOC', x: 39, align: 'left', w: 9, num: true },
  { head: 'HT / OFF', x: 56.5, align: 'right', w: 7.5, num: true },
  { head: 'ANGLE', x: 66, align: 'right', w: 9, num: true },
  { head: 'PROJ', x: 75.5, align: 'right', w: 8, num: true },
  { head: 'NOTES', x: 78, align: 'left', w: 28, muted: true },
];
const SCH_SIZES = [2.3, 2.15, 2.0, 1.85].map(toPt);

const fmtMm = (m) => String(Math.round(num(m) * 1000));
const fmtAngle = (a) => {
  const v = Math.round(normaliseAngle(a) * 10) / 10;
  return String(v >= 360 ? 0 : v);
};

function scheduleCells(c, index) {
  const base = c.location === 'base';
  return [
    tagFor(index), oneLine(c.service), String(Math.round(c.dn)), base ? 'Base' : 'Shell',
    fmtMm(base ? c.offset : c.height), fmtAngle(c.angle) + '°', String(Math.round(c.projection)), oneLine(c.notes),
  ];
}

function layoutRow(cells, size) {
  const pitch = size * PT_MM * 1.2;
  const cols = SCH_COLS.slice(1);
  const sz = cols.map((col) => (col.muted ? size * 0.93 : size));
  const fitted = cols.map((col, i) => {
    if (col.num) {
      // numeric cells never wrap: shrink the cell's font until the whole value fits
      const text = sheetText(cells[i + 1]);
      const w = estWidth(text, sz[i]);
      if (w > col.w) sz[i] = sz[i] * col.w / w;
      return text ? [text] : [];
    }
    return wrapText(cells[i + 1], sz[i], col.w - 0.6);
  });
  const lines = Math.max(1, ...fitted.map((l) => Math.min(l.length, SCH.maxLines)));
  const cut = fitted.map((l, i) => (l.length <= SCH.maxLines ? l
    : fitLines(cells[i + 1], cols[i].w - 0.6, SCH.maxLines, [sz[i]]).lines));
  return { cut, sz, lines, pitch, h: Math.max(SCH.rowMin, (lines - 1) * pitch + SCH.rowMin) };
}

function paginate(heights, capacity) {
  const pages = [[]];
  let used = 0;
  heights.forEach((h, i) => {
    if (used + h > capacity && pages[pages.length - 1].length) { pages.push([]); used = 0; }
    pages[pages.length - 1].push(i);
    used += h;
  });
  return pages;
}

/** Schedule drawn into one primitive list per page. */
function schedulePages(model) {
  const Z = ZONES.SCHEDULE;
  const capacity = Z.y + Z.h - 2 - SCH.rowTop - SCH.noteRoom;
  const items = [];
  model.connections.forEach((c, i) => { if (validConnection(c).length === 0) items.push(scheduleCells(c, i)); });
  let size = SCH_SIZES[0], laid = [], groups = [[]];
  for (const s of SCH_SIZES) {
    size = s;
    laid = items.map((cells) => layoutRow(cells, s));
    groups = paginate(laid.map((r) => r.h), capacity);
    if (groups.length === 1) break;
  }
  const x0 = Z.x;
  return groups.map((idxs, pageNo) => {
    const out = [];
    heading(out, x0 + 9.5, SCH.dotY + 0.8, pageNo ? 'CONNECTION SCHEDULE (CONTINUED)' : 'CONNECTION SCHEDULE');
    SCH_COLS.forEach((col) => {
      const hs = { mm: 1.8, spacing: 0.15 };
      out.push(sText(x0 + col.x + (col.head === 'TAG' ? 0.5 : 0), SCH.headY, col.head, S.h, col.align || 'left', hs));
    });
    out.push(pLine(x0 + 5, SCH.ruleY, x0 + Z.w - 4, SCH.ruleY, 0.3, null, C.hatch));
    if (!idxs.length) {
      out.push(sText(x0 + 5, SCH.rowTop + 4.3, 'No connections', S.m));
      return out;
    }
    let y = SCH.rowTop;
    const cap = size * PT_MM * 0.72;
    idxs.forEach((ri) => {
      const r = laid[ri];
      const base = y + 3.2 + cap / 2;
      // tag pill
      out.push(pRect(x0 + 4.5, y + 1.4, 6.6, 3.4, 0.3, { fill: C.white, stroke: C.green, rx: 1.7 }));
      out.push(pText(x0 + 7.8, y + 1.4 + 1.7 + capH(toPt(1.9)) / 2, items[ri][0], toPt(1.9), 'center', true, C.green));
      SCH_COLS.slice(1).forEach((col, ci) => {
        const sz = r.sz[ci];
        r.cut[ci].forEach((ln, li) => {
          out.push(pText(x0 + col.x, base + li * r.pitch, ln, sz, col.align, false, col.muted ? C.muted : undefined));
        });
      });
      y += r.h;
      out.push(pLine(x0 + 5, y, x0 + Z.w - 4, y, 0.25, null, C.rule));
    });
    out.push(sText(x0 + 5, y + 5, 'Heights to centreline above floor; base rows give offset from centre.', S.m, 'left', { mm: 1.9 }));
    return out;
  });
}

// -- INFO zone: volumes then notes --
function infoPrims(model, vol) {
  const I = ZONES.INFO;
  const out = [];
  const x0 = I.x + 6, xr = I.x + I.w - 6;
  let y = I.y + 9.1;
  const bs = vol ? bands(model.levels, model.tank) : [];
  if (bs.length) {
    heading(out, x0, y, 'VOLUMES');
    const hs = { mm: 1.9, spacing: 0.2 };
    const cx = { from: x0 + 50, to: x0 + 68, depth: x0 + 87, vol: xr - 2 };
    const hy = y + 5.9;
    out.push(sText(x0, hy, 'BAND', S.h, 'left', hs), sText(cx.from, hy, 'FROM', S.h, 'right', hs),
      sText(cx.to, hy, 'TO', S.h, 'right', hs), sText(cx.depth, hy, 'DEPTH', S.h, 'right', hs),
      sText(cx.vol, hy, 'm³', S.h, 'right', hs));
    out.push(pLine(x0, y + 7.4, xr, y + 7.4, 0.3, null, C.hatch));
    const rows = bs.slice().reverse(); // top of the tank first, as the mock-up
    const body = { mm: 2.4 };
    let by = y + 11.4;
    rows.forEach((b, i) => {
      const work = b.name === 'Working volume';
      const over = work ? { color: C.green, bold: true } : {};
      out.push(sText(x0, by, b.name, S.t, 'left', { ...body, ...over }),
        sText(cx.from, by, fmtMm(b.from), S.t, 'right', body), sText(cx.to, by, fmtMm(b.to), S.t, 'right', body),
        sText(cx.depth, by, fmtMm(b.depth), S.t, 'right', body),
        sText(cx.vol, by, b.volume.toFixed(1), S.t, 'right', { ...body, ...over }));
      if (i < rows.length - 1) out.push(pLine(x0, by + 1.5, xr, by + 1.5, 0.25, null, C.rule));
      by += 5;
    });
    const last = by - 5;
    out.push(pLine(x0, last + 1.8, xr, last + 1.8, 0.3, null, C.hatch));
    const total = bs.reduce((q, b) => q + b.volume, 0);
    out.push(sText(x0, last + 6, 'Gross to top of tank', S.v), sText(cx.vol, last + 6, total.toFixed(1), S.v, 'right'));
    y = last + 6 + 12.6;
  }
  heading(out, x0, y, 'NOTES');
  const paras = [{ t: FIXED_NOTE, mm: 2.2, color: C.muted },
    ...String(model.notes || '').split(/\r?\n/).map(oneLine).filter(Boolean).map((t) => ({ t, mm: 2.5 }))];
  const bottom = I.y + I.h - 3;
  const first = y + 5.9;
  const wrapW = (xr - x0) * 0.8; // conservative: the fixed note is capitals
  let chosen = null;
  for (const f of [1, 0.92, 0.85, 0.78, 0.7]) {
    const lines = [];
    paras.forEach((p, pi) => {
      const size = toPt(p.mm * f), pitch = p.mm * f * 1.55;
      wrapText(p.t, size, wrapW).forEach((l, li) => lines.push({ l, size, pitch, color: p.color, gap: pi > 0 && li === 0 ? 2 * f : 0 }));
    });
    chosen = lines;
    const end = lines.reduce((q, ln, i) => q + ln.gap + (i ? lines[i - 1].pitch : 0), first);
    if (end <= bottom) break;
  }
  let lines = chosen;
  const endAt = (n) => lines.slice(0, n).reduce((q, ln, i) => q + ln.gap + (i ? lines[i - 1].pitch : 0), first);
  if (endAt(lines.length) > bottom) {
    let n = lines.length;
    while (n > 1 && endAt(n) > bottom) n--;
    lines = lines.slice(0, n);
    const last = lines[n - 1], m = maxCharsFor(last.size, wrapW);
    lines[n - 1] = { ...last, l: last.l.slice(0, Math.max(0, Math.min(last.l.length, m - 3))) + '...' };
  }
  let ty = first;
  lines.forEach((ln, i) => {
    ty += ln.gap + (i ? lines[i - 1].pitch : 0);
    out.push(pText(x0, ty, ln.l, ln.size, 'left', false, ln.color));
  });
  return out;
}

function placeholderPrims() {
  const cx = ZONES.PLAN.x + ZONES.PLAN.w / 2;
  const cy = (ZONES.PLAN.y + ZONES.FRONT.y + ZONES.FRONT.h) / 2;
  return [pText(cx, cy, 'Enter the tank diameter and height', 9, 'center')];
}

// ---- The three views and the level column ----

/** Sheet-mm centres: plan {cx,cy}; front and side {cx,floorY} (shared floor line). */
export function viewFrames(model, denominator) {
  const den = num(denominator) || 1;
  const k = 1000 / den;
  const H = num(model.tank && model.tank.height);
  const A = annotFor(model, den).front;
  const room = ZONES.FRONT.h - A.top - A.bottom;
  const floorY = ZONES.FRONT.y + A.top + Math.max(0, (room - H * k) / 2) + H * k;
  return {
    plan: { cx: frontCx(), cy: ZONES.PLAN.y + ZONES.PLAN.h / 2 },
    front: { cx: frontCx(), floorY },
    side: { cx: ZONES.SIDE.x + ZONES.SIDE.w / 2, floorY },
  };
}

function taggedRows(model) {
  const rows = [];
  model.connections.forEach((c, i) => { if (validConnection(c).length === 0) rows.push({ c, tag: tagFor(i) }); });
  return rows;
}

const PILL_H = 3.6;
const pillWidth = (text) => Math.max(7, estWidth(text, toPt(2.1)) + 3);
/** A tag pill centred at (cx, cy), its text in green. */
function pillPrims(cx, cy, text, ref) {
  const w = pillWidth(text);
  return [
    withRef(pRect(cx - w / 2, cy - PILL_H / 2, w, PILL_H, 0.3, { fill: C.white, stroke: C.green, rx: PILL_H / 2 }), ref),
    withRef(pText(cx, cy + capH(toPt(2.1)) / 2, text, toPt(2.1), 'center', true, C.green), ref),
  ];
}
const box = (x0, y0, x1, y1) => ({ x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) });
const boxHit = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
/**
 * First candidate centre whose pill clears every obstacle and stays inside `within`; else the
 * first candidate nudged inside. Returns {x, y, b} with b the pill's box.
 */
function placePill(w, cands, obs, within) {
  const mk = (c) => ({ x: c.x, y: c.y, b: box(c.x - w / 2, c.y - PILL_H / 2, c.x + w / 2, c.y + PILL_H / 2) });
  const inside = (b) => !within || (b.x0 >= within.x0 - 1e-9 && b.x1 <= within.x1 + 1e-9 && b.y0 >= within.y0 - 1e-9 && b.y1 <= within.y1 + 1e-9);
  for (const c of cands) {
    const m = mk(c);
    if (inside(m.b) && !obs.some((o) => boxHit(m.b, o))) return m;
  }
  let { x, y } = cands[0];
  if (within) {
    if (within.x1 - within.x0 >= w) x = Math.min(Math.max(x, within.x0 + w / 2), within.x1 - w / 2);
    if (within.y1 - within.y0 >= PILL_H) y = Math.min(Math.max(y, within.y0 + PILL_H / 2), within.y1 - PILL_H / 2);
  }
  return mk({ x, y });
}
const leadLine = (x1, y1, x2, y2, ref) => withRef(pLine(x1, y1, x2, y2, 0.2, null, C.lead), ref);

/** The view title: green dot, spaced bold caps, on the zone's bottom line. */
function viewTitle(out, x, y, label, ref) {
  out.push(withRef(pDot(x, y - 0.8), ref), withRef(sText(x + 2.5, y, label, S.h), ref));
}

function planPrims(model, den, fr, rows, vol) {
  const k = 1000 / den, R = model.tank.diameter / 2, Rs = R * k;
  const { cx, cy } = fr.plan;
  const Z = ZONES.PLAN;
  const out = [];
  const ext = Rs + 5;
  out.push(pLine(cx, cy - ext, cx, cy + ext, 0.25, DASH_CL, C.hatch), pLine(cx - ext, cy, cx + ext, cy, 0.25, DASH_CL, C.hatch));
  out.push({ type: 'circle', cx, cy, r: Rs, lw: 0.8, dash: null, fill: vol ? C.waterFaint : null, ref: 'view-plan' });

  // datum arrow at the zone's top-right
  const ax = Z.x + Z.w - 18;
  out.push({ type: 'polyline', pts: [[ax, Z.y + 20], [ax - 2, Z.y + 24.5], [ax + 2, Z.y + 24.5]], closed: true, lw: 0, dash: null, fill: C.green });
  out.push(pLine(ax, Z.y + 24.5, ax, Z.y + 32, 0.4, null, C.green));
  out.push(sText(ax, Z.y + 18, '0°', S.v, 'center'), sText(ax, Z.y + 36, 'datum', S.m, 'center'));

  // 90 / 180 / 270 labels beyond the centreline ends
  const cap = capH(toPt(S.m.mm));
  const wl = (s) => estWidth(s, toPt(S.m.mm));
  out.push(sText(cx + Rs + 7, cy + cap / 2, '90°', S.m));
  out.push(sText(Math.max(cx - Rs - 7, Z.x + 1 + wl('270°')), cy + cap / 2, '270°', S.m, 'right'));
  out.push(sText(cx + 2, Math.min(cy + Rs + 5.5, Z.y + Z.h - 1), '180°', S.m));

  for (const { c, tag } of rows) {
    const t = rad(normaliseAngle(c.angle));
    const d = { x: Math.sin(t), y: -Math.cos(t) }, n = { x: Math.cos(t), y: Math.sin(t) };
    const cardinal = Math.abs(Math.round(normaliseAngle(c.angle) / 90) * 90 - normaliseAngle(c.angle)) < 1e-9;
    const label = fmtAngle(c.angle) + '°';
    const pw = pillWidth(tag), extN = (a, b) => Math.abs(n.x) * a + Math.abs(n.y) * b;
    const w = c.dn / 2 / den;
    if (c.location === 'shell') {
      const at = (s, o) => [cx + d.x * s + n.x * o, cy + d.y * s + n.y * o];
      const s0 = w < Rs ? Math.sqrt(Rs * Rs - w * w) : 0;
      const e = Math.max((R + c.projection / 1000) * k, s0);
      if (e - s0 > 1e-6) {
        out.push({ type: 'polyline', pts: [at(s0, -w), at(e, -w), at(e, w), at(s0, w)], closed: true, lw: 0.35, dash: null, fill: C.white, ref: tag });
      }
      const [f1x, f1y] = at(e, -(w + 0.7)), [f2x, f2y] = at(e, w + 0.7);
      out.push(withRef(pLine(f1x, f1y, f2x, f2y, 0.5), tag));
      const off = w + 0.7 + 1.2;
      const [px, py] = at(e, off + extN(pw / 2, PILL_H / 2));
      const [sx, sy] = at(e, w + 0.7);
      out.push(leadLine(sx, sy, px, py, tag), ...pillPrims(px, py, tag, tag));
      if (!cardinal) {
        const [lx, ly] = at(e, -(off + extN(wl(label) / 2, cap / 2)));
        out.push(withRef(sText(lx, ly + cap / 2, label, S.m, 'center'), tag));
      }
    } else {
      const p = planPoint(c.offset, c.angle);
      const px = cx + p.x * k, py = cy - p.y * k;
      out.push({ type: 'circle', cx: px, cy: py, r: w, lw: 0.3, dash: DASH_HID, fill: null, ref: tag });
      const extD = (a, b) => Math.abs(d.x) * a + Math.abs(d.y) * b;
      const reach = w + 2 + extD(pw / 2, PILL_H / 2);
      out.push(leadLine(px + d.x * w, py + d.y * w, px + d.x * reach, py + d.y * reach, tag),
        ...pillPrims(px + d.x * reach, py + d.y * reach, tag, tag));
      if (!cardinal) {
        const lr = w + 1.5 + extD(wl(label) / 2, cap / 2);
        out.push(withRef(sText(px - d.x * lr, py - d.y * lr + cap / 2, label, S.m, 'center'), tag));
      }
    }
  }
  viewTitle(out, Z.x + 4, Z.y + Z.h - 1.5, 'PLAN · ROOF OMITTED', 'view-plan');
  return out;
}

function fmtLevel(m) { const v = Math.round(num(m) * 1000); return (v >= 0 ? '+' : '') + v; }

/** Name of the level that controls (the highest of TWL, inlet soffit, overflow soffit). */
function controlName(model) {
  const lv = model.levels;
  for (const c of model.connections) {
    if ((c.pulled === 'inlet' || c.pulled === 'overflow') && validConnection(c).length === 0
      && Math.abs(c.height + c.dn / 2000 - lv.controlling) < 1e-4) {
      return c.pulled === 'inlet' ? 'Controls: inlet' : 'Controls: overflow';
    }
  }
  return 'Controlling level';
}

/** The level column rows, top first: only levels inside the shell, one row per distinct value. */
function levelRows(model) {
  const lv = model.levels, H = model.tank.height;
  const list = [{ name: 'Top of tank', v: H, solid: true, green: true }];
  if (lv.controlling > lv.twl + 1e-9) list.push({ name: controlName(model), v: lv.controlling, solid: false, green: true });
  list.push({ name: 'TWL', v: lv.twl, solid: true, green: true, valueGreen: true });
  list.push({ name: 'MWL', v: lv.mwl, solid: false, green: false });
  list.push({ name: lv.datumLabel, v: lv.datum, solid: false, green: false });
  const out = [];
  for (const r of list) {
    if (!(r.v > 1e-9 && r.v <= H + 1e-9)) continue;
    if (out.some((o) => Math.abs(o.v - r.v) <= 1e-9)) continue;
    out.push(r);
  }
  return out.sort((a, b) => b.v - a.v);
}

const SHORT_BAND = { 'Dead volume': 'Dead', Submergence: 'Submergence', 'Working volume': 'Working', Ullage: 'Ullage', Freeboard: 'Freeboard' };

function elevationPrims(view, model, den, frames, rows, vol) {
  const fr = frames[view];
  const front = view === 'front';
  const k = 1000 / den, R = model.tank.diameter / 2, H = model.tank.height;
  const Z = front ? ZONES.FRONT : ZONES.SIDE;
  const ref = 'view-' + view;
  const L = fr.cx - R * k, Rt = fr.cx + R * k, fl = fr.floorY, top = fl - H * k;
  const out = [];
  const lv = vol ? model.levels : null;
  const clampH = (v) => Math.min(Math.max(num(v), 0), H);

  if (front && lv) {
    const mwl = clampH(lv.mwl), twl = clampH(lv.twl), ctrl = clampH(lv.controlling);
    if (mwl > 1e-9) out.push({ ...pRect(L, fl - mwl * k, 2 * R * k, mwl * k, 0, { fill: C.waterDeep }), ref: 'band' });
    if (twl - mwl > 1e-9) out.push({ ...pRect(L, fl - twl * k, 2 * R * k, (twl - mwl) * k, 0, { fill: C.water }), ref: 'band' });
    if (twl > 1e-9 && twl < H - 1e-9) out.push({ ...pLine(L, fl - twl * k, Rt, fl - twl * k, 0.45, null, C.green), ref: 'level' });
    if (H - ctrl > 1e-9) {
      out.push(...hatchLines(L, top, Rt, fl - ctrl * k, 2.2, '/', 0.45, C.hatch, 'band'));
      if (ctrl > twl + 1e-9) out.push({ ...pLine(L, fl - ctrl * k, Rt, fl - ctrl * k, 0.25, DASH_LEAD, C.lead), ref: 'level' });
    }
  }
  // ground
  const gext = Math.min(10, Math.max(0, L - Z.x - 0.5));
  out.push(...hatchLines(L - gext + 2, fl, Rt + gext - 2, fl + 4, 2.4, '\\', 0.35, C.hatch, ref));
  out.push(withRef(pLine(L - gext, fl, Rt + gext, fl, 0.35), ref));
  out.push(pLine(fr.cx, top - 4, fr.cx, fl + 7, 0.25, DASH_CL, C.hatch));
  // shell
  out.push({ ...pRect(L, top, 2 * R * k, H * k, 0.8, { fill: !front && lv ? C.waterFaint : null }), ref });

  // dimensions first (they are obstacles for the tag pills), appended after the pills
  const dimOut = [], obs = [];
  if (front) {
    // overall height, outside left; the value sits in a gap of the dimension line
    const dx = L - 8, mid = (top + fl) / 2, vh = capH(toPt(S.v.mm));
    dimOut.push(pLine(dx, top, dx, mid - vh / 2 - 1.2, 0.2), pLine(dx, mid + vh / 2 + 1.2, dx, fl, 0.2));
    dimOut.push(pLine(dx - 1.5, top, L - 2, top, 0.2), pLine(dx - 1.5, fl, dx + 1.5, fl, 0.2));
    dimOut.push(sText(dx, mid + vh / 2, fmtMm(H), S.v, 'center'));
  }
  if (front && lv) {
    // depth dimensions inside the tank, left
    const dxi = L + 5;
    const bcap = capH(toPt(S.m.mm));
    for (const b of bands(model.levels, model.tank)) {
      const yT = fl - b.to * k, yB = fl - b.from * k;
      dimOut.push(pLine(dxi, yT, dxi, yB, 0.2), pLine(dxi - 1.5, yT, dxi + 1.5, yT, 0.2), pLine(dxi - 1.5, yB, dxi + 1.5, yB, 0.2));
      obs.push(box(dxi - 1.7, yT, dxi + 1.7, yB));
      if (b.depth * k < 3.4) continue;
      const mid = (yT + yB) / 2, name = SHORT_BAND[b.name] || b.name;
      const note = (y, text, st) => {
        dimOut.push(sText(dxi + 2.5, y, text, st));
        obs.push(box(dxi + 2.3, y - bcap - 0.4, dxi + 2.7 + estWidth(text, toPt(st.mm)), y + 0.5));
      };
      if (b.name === 'Working volume') {
        const two = b.depth * k >= 8;
        note(mid + (two ? 0.4 : bcap / 2), `${name} ${fmtMm(b.depth)}`, S.t);
        if (two) note(mid + 3.8, `${b.volume.toFixed(1)} m³`, S.m);
      } else {
        note(mid + bcap / 2, `${name} ${fmtMm(b.depth)}`, S.m);
      }
    }
  }

  // connections
  const placed = [];
  for (const { c, tag } of rows) {
    const r = c.dn / 2 / den;
    if (c.location === 'shell') {
      const near = projectShell(view, R, c.angle);
      const xa = fr.cx + near.x * k;
      const xf = fr.cx + projectShell(view, R + c.projection / 1000, c.angle).x * k;
      const yC = fl - c.height * k;
      const rx = faceHalfWidth(view, c.dn, c.angle) / den;
      const len = Math.abs(xf - xa);
      if (near.side === 'edge') {
        if (len > 1e-6) out.push({ ...pRect(Math.min(xa, xf), yC - r, len, 2 * r, 0.35, { fill: C.white }), ref: tag });
        out.push(withRef(pLine(xf, yC - r - 0.7, xf, yC + r + 0.7, 0.5), tag));
      } else {
        const hidden = near.side === 'far';
        const dash = hidden ? DASH_HID : null, lw = hidden ? 0.3 : 0.35;
        if (len > 1e-6) for (const y of [yC - r, yC + r]) out.push(withRef(pLine(xa, y, xf, y, lw, dash), tag));
        const el = { type: 'ellipse', cx: xf, cy: yC, rx, ry: r, lw, dash, ref: tag };
        if (!hidden) el.fill = C.white;
        out.push(el);
        if (!hidden && Math.abs(rx - r) < 1e-6) {
          out.push({ type: 'ellipse', cx: xf, cy: yC, rx: r * 1.35, ry: r * 1.35, lw: 0.25, dash: null, ref: tag });
        }
      }
      const reach = rx * 1.35 + 0.8;
      obs.push(box(Math.min(xa, xf) - reach, yC - r - 0.8, Math.max(xa, xf) + reach, yC + r + 0.8));
      placed.push({ c, tag, xa, yC, r, rx });
    } else {
      const p = planPoint(c.offset, c.angle);
      const x = fr.cx + (front ? p.x : p.y) * k;
      const len = c.projection / den;
      if (len > 1e-6) out.push({ ...pRect(x - r, fl, 2 * r, len, 0.35, { fill: C.white }), ref: tag });
      out.push(withRef(pLine(x - r - 0.6, fl + len, x + r + 0.6, fl + len, 0.5), tag));
      obs.push(box(x - r - 0.8, fl, x + r + 0.8, fl + len + 0.8));
      placed.push({ c, tag, x, len, r });
    }
  }

  // tag pills: inside the shell, towards the centre and below the face where there is room;
  // moved sideways or above when that would sit on a dimension, another stub or another pill
  const pills = [];
  const inShell = box(L + 0.8, top + 0.8, Rt - 0.8, fl - 0.8);
  const belowFloor = box(Z.x + 1, fl, Z.x + Z.w - 1, fl + 20);
  for (const it of placed) {
    const { c, tag, r } = it;
    if (c.location === 'shell') {
      const text = front ? `${tag} ${fmtLevel(c.height)}` : tag;
      const pw = pillWidth(text);
      const s = it.xa - fr.cx > 1e-6 ? -1 : it.xa - fr.cx < -1e-6 ? 1 : -1;
      const cands = [];
      for (let j = 0; j < 3; j++) {
        for (const sx of [s, -s]) {
          for (const dy of [r + 3.2, -(r + 3.2), r + 7.4, -(r + 7.4)]) {
            cands.push({ x: it.xa + sx * (it.rx + 1.5 + pw / 2 + j * (pw + 1.5)), y: it.yC + dy, sx, dy });
          }
        }
      }
      const m = placePill(pw, cands, obs, inShell);
      const pick = cands.find((q) => q.x === m.x && q.y === m.y) || cands[0];
      obs.push(m.b);
      pills.push(leadLine(it.xa + pick.sx * it.rx * 0.7, it.yC + Math.sign(pick.dy) * r * 0.7, m.x, m.y, tag), ...pillPrims(m.x, m.y, text, tag));
    } else {
      const pw = pillWidth(tag);
      const s = it.x - fr.cx > 1e-6 ? -1 : 1;
      const cands = [];
      for (let j = 0; j < 3; j++) for (const sx of [s, -s]) cands.push({ x: it.x + sx * (r + 3.8 + pw / 2 + j * (pw + 1.5)), y: fl + it.len + 3.2, sx });
      const m = placePill(pw, cands, obs, belowFloor);
      const pick = cands.find((q) => q.x === m.x) || cands[0];
      obs.push(m.b);
      pills.push(leadLine(it.x + pick.sx * r, fl + it.len + 1, m.x, m.y, tag), ...pillPrims(m.x, m.y, tag, tag));
    }
  }
  out.push(...pills, ...dimOut);

  if (front && lv) {
    // level column, right
    let prev = -Infinity;
    for (const r of levelRows(model)) {
      const y = fl - r.v * k;
      const ly = Math.max(y + 0.9, prev + 5);
      prev = ly;
      const mk = r.green ? C.green : C.muted;
      out.push({ type: 'polyline', pts: [[Rt, y], [Rt + 5, y], [Rt + 7, ly - 0.9]], closed: false, lw: 0.2, dash: r.solid ? null : DASH_LEAD, fill: null, stroke: C.lead, ref: 'level' });
      out.push({ type: 'polyline', pts: [[Rt + 7.3, ly - 2.6], [Rt + 9.9, ly - 2.6], [Rt + 8.6, ly - 0.6]], closed: true, lw: 0, dash: null, fill: mk, ref: 'level' });
      out.push(withRef(sText(Rt + 11, ly, fmtLevel(r.v), S.v, 'left', r.valueGreen ? { color: C.green } : {}), 'level'));
      out.push(withRef(sText(Rt + 19.5, ly, r.name, S.m), 'level'));
    }
  }

  if (front) {
    out.push(sText(L, Z.y + Z.h - 1.5, `Ø ${fmtMm(model.tank.diameter)} internal · levels in mm above floor`, S.m));
    viewTitle(out, Z.x + Z.w - 31, Z.y + Z.h - 1.5, 'FRONT · FROM 180°', ref);
  } else {
    out.push(sText(L + 1, top - 2.2, '180°', S.m), sText(Rt - 1, top - 2.2, '0°', S.m, 'right'));
    viewTitle(out, Z.x + 6, Z.y + Z.h - 1.5, 'SIDE · FROM 90°', ref);
  }
  return out;
}

const showVolumes = (model) => !!(model.levels && model.showVolumes !== false);

/** The three views as primitive lists, sheet mm. Only meaningful for a valid tank. */
export function viewPrims(model, denominator) {
  const fr = viewFrames(model, denominator);
  const rows = taggedRows(model);
  const vol = showVolumes(model);
  return {
    plan: planPrims(model, denominator, fr, rows, vol),
    front: elevationPrims('front', model, denominator, fr, rows, vol),
    side: elevationPrims('side', model, denominator, fr, rows, vol),
  };
}

/** The A3 sheet: pages of primitives, the chosen scale and the drawing checks. */
export function buildSheet(model) {
  const scale = chooseScale(model);
  const sched = schedulePages(model);
  const pageCount = sched.length;
  const vol = showVolumes(model);
  const pages = sched.map((schedule, pageNo) => {
    const prims = [...framePrims(pageNo), ...schedule];
    if (pageNo === 0) {
      prims.push(...infoPrims(model, vol));
      if (!validTank(model)) prims.push(...placeholderPrims());
      if (validTank(model)) {
        const v = viewPrims(model, scale.denominator);
        prims.push(...v.plan, ...v.front, ...v.side);
      }
    }
    prims.push(...titleBlockPrims(model, scale, pageNo, pageCount));
    return prims;
  });
  const issues = checkDrawing(model);
  if (scale.fallback) issues.push({ kind: 'scaleFallback', ids: [], requested: model.scale });
  return { pages, scale, issues };
}

// ---- Vector PDF ----
// Pure: calls only methods of the jsPDF instance it is given. Sheet mm in, PDF mm out (unit 'mm').
const PDF_INK = '#1c1917';

/** Draw primitives onto the current page of a jsPDF instance (unit mm). Matches the SVG writer. */
export function primitivesToPdf(pdf, prims) {
  pdf.setLineJoin('round');
  for (const p of prims) {
    if (p.type === 'text') {
      pdf.setTextColor(p.color || PDF_INK);
      pdf.setFont('helvetica', p.bold ? 'bold' : 'normal');
      pdf.setFontSize(p.size);
      const str = String(p.text);
      const align = p.align || 'left';
      const opts = { align };
      let x = p.x;
      if (p.spacing) {
        opts.charSpace = p.spacing;
        // jsPDF's right/centre alignment ignores charSpace (Tc adds spacing after every glyph),
        // so shift the anchor by the extra width ourselves.
        const extra = p.spacing * str.length;
        if (align === 'right') x -= extra;
        else if (align === 'center') x -= extra / 2;
      }
      pdf.text(str, x, p.y, opts);
      continue;
    }
    if (!['line', 'polyline', 'circle', 'ellipse', 'rect'].includes(p.type)) continue;
    const hasFill = p.type !== 'line' && !!p.fill;
    const hasLine = p.lw !== 0;
    if (!hasFill && !hasLine) continue;
    const style = hasFill && hasLine ? 'FD' : hasFill ? 'F' : 'S';
    if (hasLine) {
      pdf.setDrawColor(p.stroke || PDF_INK);
      pdf.setLineWidth(p.lw ?? 0.25);
    }
    if (hasFill) pdf.setFillColor(p.fill);
    const dashed = hasLine && Array.isArray(p.dash) && p.dash.length > 0;
    if (dashed) pdf.setLineDashPattern(p.dash, 0);
    switch (p.type) {
      case 'line': pdf.line(p.x1, p.y1, p.x2, p.y2); break;
      case 'polyline': {
        if (!p.pts || p.pts.length < 2) break;
        const [x0, y0] = p.pts[0];
        const segs = p.pts.slice(1).map(([x, y], i) => [x - p.pts[i][0], y - p.pts[i][1]]);
        pdf.lines(segs, x0, y0, [1, 1], style, !!p.closed);
        break;
      }
      case 'circle': pdf.circle(p.cx, p.cy, p.r, style); break;
      case 'ellipse': pdf.ellipse(p.cx, p.cy, p.rx, p.ry, style); break;
      case 'rect':
        if (p.rx) pdf.roundedRect(p.x, p.y, p.w, p.h, p.rx, p.rx, style);
        else pdf.rect(p.x, p.y, p.w, p.h, style);
        break;
    }
    if (dashed) pdf.setLineDashPattern([], 0);
  }
}

/** The sheet as a new A3 landscape PDF, one page per sheet page. JsPDF is the jsPDF constructor. */
export function renderSheetPdf(JsPDF, model) {
  const sheet = buildSheet(model);
  const pdf = new JsPDF({ orientation: 'landscape', unit: 'mm', format: 'a3' });
  sheet.pages.forEach((prims, i) => {
    if (i > 0) pdf.addPage('a3', 'landscape');
    primitivesToPdf(pdf, prims);
  });
  return pdf;
}
