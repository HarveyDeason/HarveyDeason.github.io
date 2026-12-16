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

// ---- Sheet frame: scale, zones, schedule, volumes, notes, title block, pages ----

export const ZONES = {
  PLAN: { x: 10, y: 10, w: 145, h: 120 },
  FRONT: { x: 10, y: 130, w: 145, h: 157 },
  INFO: { x: 155, y: 10, w: 145, h: 120 },
  SIDE: { x: 155, y: 130, w: 145, h: 157 },
  SCHEDULE: { x: 300, y: 10, w: 110, h: 227 },
  TITLE: { x: 300, y: 237, w: 110, h: 50 },
};
export const ANNOT = 18;

const PT_MM = 0.3528;
const CHAR_EM = 0.55; // average glyph width in em; the estimate used for all layout
const estWidth = (text, sizePt) => String(text).length * CHAR_EM * sizePt * PT_MM;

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

/** One scale for all views: the largest standard scale that fits, else the smallest whole denominator that does. */
export function chooseScale(model) {
  if (!validTank(model)) return { denominator: 50, standard: true };
  const rows = validRows(model);
  const shellProj = Math.max(0, ...rows.filter((c) => c.location === 'shell').map((c) => c.projection));
  const baseProj = Math.max(0, ...rows.filter((c) => c.location === 'base').map((c) => c.projection));
  const D = model.tank.diameter * 1000, H = model.tank.height * 1000;
  const plan = D + 2 * shellProj, elW = plan, elH = H + baseProj;
  const a = 2 * ANNOT;
  const planRoom = Math.min(ZONES.PLAN.w, ZONES.PLAN.h) - a;
  const wRoom = Math.min(ZONES.FRONT.w, ZONES.SIDE.w) - a;
  const hRoom = Math.min(ZONES.FRONT.h, ZONES.SIDE.h) - a;
  const fits = (den) => plan / den <= planRoom && elW / den <= wRoom && elH / den <= hRoom;
  for (const den of STANDARD_SCALES) if (fits(den)) return { denominator: den, standard: true };
  let den = Math.max(STANDARD_SCALES[STANDARD_SCALES.length - 1] + 1,
    Math.ceil(Math.max(plan / planRoom, elW / wRoom, elH / hRoom)));
  while (!fits(den)) den++;
  while (den - 1 > STANDARD_SCALES[STANDARD_SCALES.length - 1] && fits(den - 1)) den--;
  return { denominator: den, standard: false };
}

// -- primitive helpers --
const P_LW = { border: 0.7, rule: 0.35, thin: 0.15, cell: 0.25 };
const pLine = (x1, y1, x2, y2, lw, dash = null) => ({ type: 'line', x1, y1, x2, y2, lw, dash });
const pRect = (x, y, w, h, lw) => ({ type: 'rect', x, y, w, h, lw, dash: null, fill: null });
const pText = (x, y, text, size, align = 'left', bold = false) =>
  ({ type: 'text', x, y, text: sheetText(text), size, align, bold });
const oneLine = (s) => sheetText(s).replace(/\s+/g, ' ').trim();

// -- frame --
function framePrims(pageNo) {
  const { x, y, w, h } = ZONES.SCHEDULE;
  const m = A3.margin;
  const out = [pRect(m, m, A3.w - 2 * m, A3.h - 2 * m, P_LW.border)];
  out.push(pLine(x, m, x, A3.h - m, P_LW.rule));
  if (pageNo === 0) {
    out.push(pLine(ZONES.INFO.x, m, ZONES.INFO.x, A3.h - m, P_LW.rule));
    out.push(pLine(m, ZONES.FRONT.y, x, ZONES.FRONT.y, P_LW.rule));
  }
  void y; void w; void h;
  return out;
}

// -- title block --
function titleBlockPrims(model, scale, pageNo, pageCount) {
  const T = ZONES.TITLE, t = model.title || {};
  const out = [pRect(T.x, T.y, T.w, T.h, P_LW.rule)];
  const x0 = T.x, W = T.w;
  let y = T.y;
  // stamp, bold, full width
  out.push(pText(x0 + W / 2, y + 4.2, STAMP, 7, 'center', true));
  y += 6;
  const hline = (yy) => out.push(pLine(x0, yy, x0 + W, yy, P_LW.cell));
  const vline = (xx, y1, y2) => out.push(pLine(xx, y1, xx, y2, P_LW.cell));
  const label = (x, yy, s) => out.push(pText(x + 1, yy + 2.6, s, 5));
  const wide = (yy, h, lab, value) => {
    hline(yy);
    label(x0, yy, lab);
    const f = fitLines(oneLine(value), W - 3, 2, [7, 6.5, 6, 5.5, 5]);
    f.lines.forEach((ln, i) => out.push(pText(x0 + 1.5, yy + 6.2 + i * 3.1, ln, f.size)));
    void h;
  };
  const small = (x, w, yy, lab, value) => {
    label(x, yy, lab);
    const f = fitLines(oneLine(value), w - 2, 1, [7, 6.5, 6, 5.5, 5, 4.5]);
    f.lines.forEach((ln) => out.push(pText(x + 1, yy + 7.4, ln, f.size)));
  };
  wide(y, 12, 'PROJECT', t.projectName);
  y += 12;
  wide(y, 12, 'TITLE', t.drawingTitle);
  y += 12;
  hline(y);
  small(x0, 40, y, 'PROJECT NO.', t.projectNumber);
  small(x0 + 40, 35, y, 'DRAWN BY', t.drawnBy);
  small(x0 + 75, 35, y, 'DATE', t.date);
  vline(x0 + 40, y, y + 10); vline(x0 + 75, y, y + 10);
  y += 10;
  hline(y);
  small(x0, 20, y, 'REV', t.revision);
  vline(x0 + 20, y, y + 10);
  out.push(pText(x0 + 21.5, y + 4.8, `SCALE 1:${scale.denominator} @ A3`, 8, 'left', true));
  if (pageCount > 1) out.push(pText(x0 + 21.5, y + 8.6, `Sheet ${pageNo + 1} of ${pageCount}`, 6));
  vline(x0 + 65, y, y + 10);
  // third-angle projection symbol: truncated cone, front view then end view
  out.push(pText(x0 + 66.5, y + 5.8, 'THIRD ANGLE', 4.5));
  // axis horizontal: tall side left, short side right, end view (from the small end) to the right
  const ay = y + 5, tallH = 7, shortH = 3.4, tx = x0 + 80, sx = x0 + 86, ccx = x0 + 96;
  out.push({ type: 'polyline', pts: [[tx, ay - tallH / 2], [sx, ay - shortH / 2], [sx, ay + shortH / 2], [tx, ay + tallH / 2]],
    closed: true, lw: 0.25, dash: null, fill: null });
  out.push({ type: 'circle', cx: ccx, cy: ay, r: tallH / 2, lw: 0.25, dash: null, fill: null });
  out.push({ type: 'circle', cx: ccx, cy: ay, r: shortH / 2, lw: 0.25, dash: null, fill: null });
  out.push(pLine(tx - 1.5, ay, ccx + tallH / 2 + 1.5, ay, 0.1, [2, 0.6, 0.4, 0.6]));
  return out;
}

// -- connection schedule --
const COLS = [
  { head: 'Tag', w: 8, align: 'left' },
  { head: 'Service', w: 16, align: 'left' },
  { head: 'DN', w: 8, align: 'center' },
  { head: 'Location', w: 10, align: 'left' },
  { head: 'Height / offset (mm)', w: 21, align: 'center' },
  { head: 'Angle (°)', w: 10, align: 'center' },
  { head: 'Projection (mm)', w: 16, align: 'center' },
  { head: 'Notes', w: 21, align: 'left' },
];
const HEAD_TOP = 17, HEAD_H = 5.5, ROWS_TOP = HEAD_TOP + HEAD_H, ROW_MIN = 5.5, ROW_MAX_LINES = 6;
const SIZES = [7, 6.5, 6, 5.5];

const fmtMm = (m) => String(Math.round(num(m) * 1000));
const fmtAngle = (a) => String(Math.round(normaliseAngle(a) * 10) / 10);

function scheduleCells(c, index) {
  const base = c.location === 'base';
  return [
    tagFor(index), oneLine(c.service), String(Math.round(c.dn)), base ? 'Base' : 'Shell',
    fmtMm(base ? c.offset : c.height), fmtAngle(c.angle), String(Math.round(c.projection)), oneLine(c.notes),
  ];
}

function layoutRow(cells, size) {
  const pitch = size * PT_MM * 1.2;
  const fitted = cells.map((v, i) => wrapText(v, size, COLS[i].w - 1.6));
  const lines = Math.max(1, ...fitted.map((l) => Math.min(l.length, ROW_MAX_LINES)));
  const cut = fitted.map((l, i) => {
    if (l.length <= ROW_MAX_LINES) return l;
    return fitLines(cells[i], COLS[i].w - 1.6, ROW_MAX_LINES, [size]).lines;
  });
  return { cut, lines, pitch, h: Math.max(ROW_MIN, lines * pitch + 2.4) };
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
  const capacity = ZONES.SCHEDULE.y + ZONES.SCHEDULE.h - 2 - ROWS_TOP;
  const items = [];
  model.connections.forEach((c, i) => { if (validConnection(c).length === 0) items.push(scheduleCells(c, i)); });
  let size = SIZES[0], laid = [], groups = [[]];
  for (const s of SIZES) {
    size = s;
    laid = items.map((cells) => layoutRow(cells, s));
    groups = paginate(laid.map((r) => r.h), capacity);
    if (groups.length === 1) break;
  }
  const x0 = ZONES.SCHEDULE.x;
  return groups.map((idxs, pageNo) => {
    const out = [pText(x0 + 2, 14.2, pageNo ? 'CONNECTION SCHEDULE (CONTINUED)' : 'CONNECTION SCHEDULE', 8, 'left', true)];
    const rowsH = idxs.length ? idxs.reduce((s, i) => s + laid[i].h, 0) : ROW_MIN;
    const end = ROWS_TOP + rowsH;
    out.push(pRect(x0, HEAD_TOP, ZONES.SCHEDULE.w, end - HEAD_TOP, P_LW.cell));
    out.push(pLine(x0, ROWS_TOP, x0 + ZONES.SCHEDULE.w, ROWS_TOP, P_LW.cell));
    let cx = x0;
    COLS.forEach((col, i) => {
      out.push(pText(cx + col.w / 2, HEAD_TOP + 3.9, col.head, 5, 'center', true));
      cx += col.w;
      if (i < COLS.length - 1) out.push(pLine(cx, HEAD_TOP, cx, end, P_LW.cell));
    });
    if (!idxs.length) {
      out.push(pText(x0 + 1.5, ROWS_TOP + 3.9, 'No connections', 7));
      return out;
    }
    let y = ROWS_TOP;
    idxs.forEach((ri, k) => {
      const r = laid[ri];
      if (k > 0) out.push(pLine(x0, y, x0 + ZONES.SCHEDULE.w, y, P_LW.thin));
      const cap = size * PT_MM * 0.72;
      const block = (r.lines - 1) * r.pitch + cap;
      let x = x0;
      COLS.forEach((col, ci) => {
        const y0 = y + (r.h - block) / 2 + cap;
        r.cut[ci].forEach((ln, li) => {
          const tx = col.align === 'center' ? x + col.w / 2 : x + 0.8;
          out.push(pText(tx, y0 + li * r.pitch, ln, size, col.align));
        });
        x += col.w;
      });
      y += r.h;
    });
    return out;
  });
}

// -- INFO zone: volumes then notes --
function infoPrims(model) {
  const I = ZONES.INFO;
  const out = [];
  let y = I.y + 4.5;
  const x0 = I.x + 4, W = I.w - 8;
  const bs = bands(model.levels, model.tank);
  if (bs.length) {
    out.push(pText(x0, y + 1.2, 'VOLUMES', 8, 'left', true));
    const cols = [
      { head: 'Band', w: 38, align: 'left' }, { head: 'From (mm)', w: 25, align: 'center' },
      { head: 'To (mm)', w: 25, align: 'center' }, { head: 'Depth (mm)', w: 25, align: 'center' },
      { head: 'Volume (m³)', w: 0, align: 'center' },
    ];
    cols[cols.length - 1].w = W - cols.slice(0, -1).reduce((q, c) => q + c.w, 0);
    const top = y + 4, rh = 5.5;
    const rows = bs.map((b) => [b.name, fmtMm(b.from), fmtMm(b.to), fmtMm(b.depth), b.volume.toFixed(1)]);
    const end = top + rh * (rows.length + 1);
    out.push(pRect(x0, top, W, end - top, P_LW.cell));
    let cx = x0;
    cols.forEach((c, i) => {
      out.push(pText(c.align === 'center' ? cx + c.w / 2 : cx + 1, top + 3.8, c.head, 5.5, c.align, true));
      cx += c.w;
      if (i < cols.length - 1) out.push(pLine(cx, top, cx, end, P_LW.cell));
    });
    rows.forEach((r, ri) => {
      const ry = top + rh * (ri + 1);
      out.push(pLine(x0, ry, x0 + W, ry, ri === 0 ? P_LW.cell : P_LW.thin));
      let rx = x0;
      cols.forEach((c, ci) => {
        out.push(pText(c.align === 'center' ? rx + c.w / 2 : rx + 1, ry + 3.8, r[ci], 7, c.align));
        rx += c.w;
      });
    });
    y = end + 6;
  }
  out.push(pText(x0, y + 1.2, 'NOTES', 8, 'left', true));
  const paras = [FIXED_NOTE, ...String(model.notes || '').split(/\r?\n/).map(oneLine).filter(Boolean)];
  const bottom = I.y + I.h - 3;
  const top = y + 5;
  const wrapW = W * 0.8; // conservative: notes are mostly capitals
  let chosen = null;
  for (const size of [7, 6.5, 6, 5.5, 5]) {
    const pitch = size * PT_MM * 1.25;
    const lines = [];
    paras.forEach((p, pi) => wrapText(p, size, wrapW).forEach((l, li) => lines.push({ l, gap: pi > 0 && li === 0 ? 1.5 : 0 })));
    const height = lines.reduce((s, ln) => s + pitch + ln.gap, 0);
    chosen = { size, pitch, lines };
    if (top + height <= bottom) break;
  }
  const { size, pitch } = chosen;
  let lines = chosen.lines;
  const fitsN = (n) => lines.slice(0, n).reduce((s, ln) => s + pitch + ln.gap, 0) + top <= bottom;
  if (!fitsN(lines.length)) {
    let n = lines.length;
    while (n > 1 && !fitsN(n)) n--;
    lines = lines.slice(0, n);
    const m = maxCharsFor(size, wrapW);
    const last = lines[n - 1];
    lines[n - 1] = { ...last, l: last.l.slice(0, Math.max(0, Math.min(last.l.length, m - 3))) + '...' };
  }
  let ty = top + size * PT_MM * 0.8;
  lines.forEach((ln) => { ty += ln.gap; out.push(pText(x0, ty, ln.l, size)); ty += pitch; });
  return out;
}

function placeholderPrims() {
  const cx = ZONES.PLAN.x + ZONES.PLAN.w / 2;
  const cy = (ZONES.PLAN.y + ZONES.FRONT.y + ZONES.FRONT.h) / 2;
  return [pText(cx, cy, 'Enter the tank diameter and height', 9, 'center')];
}

// ---- The three views and the level bands ----

const V_LW = { shell: 0.5, stub: 0.35, flange: 0.5, ground: 0.7, dim: 0.15, bubble: 0.25 };
const DASH_FAR = [2, 1];
const DASH_LEVEL = [6, 1, 1, 1];
const BAND_FILL = {
  'Dead volume': '#e2e2e2', Submergence: '#d3e4f4', 'Working volume': '#cfe9d6',
  Ullage: '#f6ecc4', Freeboard: '#f4dcdc',
};
const RB = 2.6; // tag bubble radius, sheet mm
const SMALL_PT = 5.5;
const capH = (pt) => pt * PT_MM * 0.72;
const withRef = (p, ref) => (ref ? { ...p, ref } : p);

/** Sheet-mm centres: plan {cx,cy}; front and side {cx,floorY} (shared floor line). */
export function viewFrames(model, denominator) {
  const k = 1000 / num(denominator || 1);
  const rows = validRows(model);
  const bp = Math.max(0, ...rows.filter((c) => c.location === 'base').map((c) => c.projection));
  const H = num(model.tank && model.tank.height);
  const room = ZONES.FRONT.h - 2 * ANNOT;
  const block = H * k + bp / denominator;
  const floorY = ZONES.FRONT.y + ANNOT + Math.max(0, (room - block) / 2) + H * k;
  return {
    plan: { cx: ZONES.PLAN.x + ZONES.PLAN.w / 2, cy: ZONES.PLAN.y + ZONES.PLAN.h / 2 },
    front: { cx: ZONES.FRONT.x + ZONES.FRONT.w / 2, floorY },
    side: { cx: ZONES.SIDE.x + ZONES.SIDE.w / 2, floorY },
  };
}

function bubblePrims(out, x, y, tag) {
  out.push({ type: 'circle', cx: x, cy: y, r: RB, lw: V_LW.bubble, dash: null, fill: null, ref: tag });
  out.push(withRef(pText(x, y + capH(SMALL_PT) / 2, tag, SMALL_PT, 'center'), tag));
}

function taggedRows(model) {
  const rows = [];
  model.connections.forEach((c, i) => { if (validConnection(c).length === 0) rows.push({ c, tag: tagFor(i) }); });
  return rows;
}

function planPrims(model, den, fr, rows) {
  const k = 1000 / den, R = model.tank.diameter / 2, Rs = R * k;
  const { cx, cy } = fr.plan;
  const out = [];
  out.push({ type: 'circle', cx, cy, r: Rs, lw: V_LW.shell, dash: null, fill: null, ref: 'view-plan' });
  out.push(pLine(cx - 2, cy, cx + 2, cy, V_LW.dim), pLine(cx, cy - 2, cx, cy + 2, V_LW.dim));
  // 0/90/180/270 ticks inside the shell; 90/180/270 labelled inside, 0 by the datum arrow
  for (const a of [0, 90, 180, 270]) {
    const dx = Math.round(Math.sin(rad(a))), dy = -Math.round(Math.cos(rad(a)));
    out.push(pLine(cx + dx * (Rs - 3), cy + dy * (Rs - 3), cx + dx * Rs, cy + dy * Rs, P_LW.rule));
  }
  const cap = capH(SMALL_PT);
  out.push(pText(cx + Rs - 4.5, cy + cap / 2, '90°', SMALL_PT, 'right'));
  out.push(pText(cx, cy + Rs - 4.5, '180°', SMALL_PT, 'center'));
  out.push(pText(cx - Rs + 4.5, cy + cap / 2, '270°', SMALL_PT, 'left'));
  // datum arrow marked 0°, above the circle at the top-left of the zone
  const ax = ZONES.PLAN.x + 14, ay = ZONES.PLAN.y + 22;
  out.push(pLine(ax, ay, ax, ay - 12, 0.35));
  out.push({ type: 'polyline', pts: [[ax, ay - 14.5], [ax - 1.4, ay - 10.5], [ax + 1.4, ay - 10.5]], closed: true, lw: 0.2, dash: null, fill: '#000000' });
  out.push(pText(ax, ay - 16.5, '0°', 6.5, 'center', true));
  out.push(withRef(pText(ZONES.PLAN.x + 3, ZONES.PLAN.y + ZONES.PLAN.h - 3, 'PLAN (ROOF OMITTED)', 8, 'left', true), 'view-plan'));

  for (const { c, tag } of rows) {
    const t = rad(normaliseAngle(c.angle));
    const d = { x: Math.sin(t), y: -Math.cos(t) }, n = { x: Math.cos(t), y: Math.sin(t) };
    const at = (s, o) => [cx + d.x * s + n.x * o, cy + d.y * s + n.y * o];
    const w = c.dn / 2 / den;
    if (c.location === 'shell') {
      const s0 = w < Rs ? Math.sqrt(Rs * Rs - w * w) : 0;
      const e = Math.max((R + c.projection / 1000) * k, s0);
      for (const o of [-w, w]) {
        const [x1, y1] = at(s0, o), [x2, y2] = at(e, o);
        out.push({ ...pLine(x1, y1, x2, y2, V_LW.stub), ref: tag });
      }
      const [fx1, fy1] = at(e, -w * 1.3), [fx2, fy2] = at(e, w * 1.3);
      out.push({ ...pLine(fx1, fy1, fx2, fy2, V_LW.flange), ref: tag });
      const [lx1, ly1] = at(e, 0), [lx2, ly2] = at(e + 3, 0), [bx, by] = at(e + 3 + RB, 0);
      out.push({ ...pLine(lx1, ly1, lx2, ly2, V_LW.dim), ref: tag });
      bubblePrims(out, bx, by, tag);
      const label = fmtAngle(c.angle) + '°';
      const half = estWidth(label, SMALL_PT) / 2;
      const s = e + 3 + 2 * RB + 1.4 + Math.abs(d.x) * half + Math.abs(d.y) * cap / 2;
      const [tx, ty] = at(s, 0);
      out.push(withRef(pText(tx, ty + cap / 2, label, SMALL_PT, 'center'), tag));
    } else {
      const p = planPoint(c.offset, c.angle);
      const px = cx + p.x * k, py = cy - p.y * k;
      out.push({ type: 'circle', cx: px, cy: py, r: w, lw: V_LW.stub, dash: DASH_FAR, fill: null, ref: tag });
      const bx = px + d.x * (w + 2.5 + RB), by = py + d.y * (w + 2.5 + RB);
      out.push({ ...pLine(px + d.x * w, py + d.y * w, px + d.x * (w + 2.5), py + d.y * (w + 2.5), V_LW.dim), ref: tag });
      bubblePrims(out, bx, by, tag);
    }
  }
  return out;
}

function levelBoundaries(model) {
  const lv = model.levels, H = model.tank.height;
  if (!lv) return [];
  const list = [[lv.datumLabel, lv.datum], ['MWL', lv.mwl], ['TWL', lv.twl], ['Controlling level', lv.controlling]];
  const out = [];
  for (const [name, v] of list) {
    if (!(v > 1e-9 && v < H - 1e-9)) continue;
    if (out.some((o) => Math.abs(o.v - v) <= 1e-9)) continue;
    out.push({ name, v });
  }
  return out;
}

function elevationPrims(view, model, den, frames, rows) {
  const fr = frames[view];
  const k = 1000 / den, R = model.tank.diameter / 2, H = model.tank.height;
  const front = view === 'front';
  const ref = 'view-' + view;
  const L = fr.cx - R * k, Rt = fr.cx + R * k, fl = fr.floorY, top = fl - H * k;
  const cap = capH(SMALL_PT);
  const out = [];

  if (front && model.levels) {
    for (const b of bands(model.levels, model.tank)) {
      out.push({ type: 'rect', x: L, y: fl - b.to * k, w: 2 * R * k, h: b.depth * k, lw: 0.1, dash: null,
        fill: BAND_FILL[b.name], ref: 'band' });
    }
  }
  out.push({ type: 'rect', x: L, y: top, w: 2 * R * k, h: H * k, lw: V_LW.shell, dash: null, fill: null, ref });
  out.push({ ...pLine(L - 4, fl, Rt + 4, fl, V_LW.ground), ref });

  if (front && model.levels) {
    for (const b of bands(model.levels, model.tank)) {
      if (b.depth * k >= 3.4) out.push(withRef(pText(L + 1.5, fl - (b.from + b.to) / 2 * k + capH(5) / 2, b.name, 5), 'band'));
    }
    for (const lvl of levelBoundaries(model)) {
      const y = fl - lvl.v * k;
      out.push({ ...pLine(L - 2, y, Rt, y, V_LW.dim, DASH_LEVEL), ref: 'level' });
      out.push(withRef(pText(L - 3, y + cap / 2, `${lvl.name} ${fmtLevel(lvl.v)}`, SMALL_PT, 'right'), 'level'));
    }
  }

  for (const { c, tag } of rows) {
    const r = c.dn / 2 / den;
    if (c.location === 'shell') {
      const near = projectShell(view, R, c.angle);
      const xa = fr.cx + near.x * k;
      const xf = fr.cx + projectShell(view, R + c.projection / 1000, c.angle).x * k;
      const yC = fl - c.height * k;
      const dash = near.side === 'far' ? DASH_FAR : null;
      const rx = faceHalfWidth(view, c.dn, c.angle) / den;
      for (const y of [yC - r, yC + r]) out.push({ ...pLine(xa, y, xf, y, V_LW.stub, dash), ref: tag });
      out.push({ type: 'ellipse', cx: xf, cy: yC, rx, ry: r, lw: V_LW.stub, dash, ref: tag });
      const ok = (d) => { const bx = xf + d * (rx + 3 + RB); return Math.abs(bx - L) > RB + 0.5 && Math.abs(bx - Rt) > RB + 0.5; };
      let dir = xf < fr.cx - 1e-6 ? -1 : 1;
      if (!ok(dir) && ok(-dir)) dir = -dir;
      const bx = xf + dir * (rx + 3 + RB);
      out.push({ ...pLine(xf + dir * rx, yC, xf + dir * (rx + 3), yC, V_LW.dim), ref: tag });
      bubblePrims(out, bx, yC, tag);
      out.push(withRef(pText(bx + dir * (RB + 1), yC + cap / 2, fmtLevel(c.height), SMALL_PT, dir > 0 ? 'left' : 'right'), tag));
    } else {
      const p = planPoint(c.offset, c.angle);
      const x = fr.cx + (front ? p.x : p.y) * k;
      const len = c.projection / den;
      for (const xx of [x - r, x + r]) out.push({ ...pLine(xx, fl, xx, fl + len, V_LW.stub), ref: tag });
      out.push({ ...pLine(x - r * 1.3, fl + len, x + r * 1.3, fl + len, V_LW.flange), ref: tag });
      out.push({ ...pLine(x, fl + len, x, fl + len + 3, V_LW.dim), ref: tag });
      bubblePrims(out, x, fl + len + 3 + RB, tag);
    }
  }

  if (front) {
    // internal diameter above the roof
    const dy = top - 7;
    out.push(pLine(L, dy, Rt, dy, V_LW.dim), pLine(L, top - 1, L, dy - 1.5, V_LW.dim), pLine(Rt, top - 1, Rt, dy - 1.5, V_LW.dim));
    out.push(pLine(L, dy - 1.2, L, dy + 1.2, 0.35), pLine(Rt, dy - 1.2, Rt, dy + 1.2, 0.35));
    out.push(pText(fr.cx, dy - 1.2, `ID ${fmtMm(model.tank.diameter)}`, 6.5, 'center'));
    // overall height, right-hand side
    const dx = ZONES.FRONT.x + ZONES.FRONT.w - 5;
    out.push(pLine(dx, top, dx, fl, V_LW.dim), pLine(Rt + 4, top, dx + 1.5, top, V_LW.dim), pLine(Rt + 4, fl, dx + 1.5, fl, V_LW.dim));
    out.push(pLine(dx - 1.2, top + 1.2, dx + 1.2, top - 1.2, 0.35), pLine(dx - 1.2, fl + 1.2, dx + 1.2, fl - 1.2, 0.35));
    out.push(pText(dx - 1.5, (top + fl) / 2 + capH(6.5) / 2, fmtMm(H), 6.5, 'right'));
  }
  const zone = front ? ZONES.FRONT : ZONES.SIDE;
  out.push(withRef(pText(fr.cx, zone.y + zone.h - 3, front ? 'FRONT VIEW (FROM 180°)' : 'SIDE VIEW (FROM 90°)', 8, 'center', true), ref));
  return out;
}

function fmtLevel(m) { const v = Math.round(num(m) * 1000); return (v >= 0 ? '+' : '') + v; }

/** The three views as primitive lists, sheet mm. Only meaningful for a valid tank. */
export function viewPrims(model, denominator) {
  const fr = viewFrames(model, denominator);
  const rows = taggedRows(model);
  return {
    plan: planPrims(model, denominator, fr, rows),
    front: elevationPrims('front', model, denominator, fr, rows),
    side: elevationPrims('side', model, denominator, fr, rows),
  };
}

/** The A3 sheet: pages of primitives, the chosen scale and the drawing checks. */
export function buildSheet(model) {
  const scale = chooseScale(model);
  const sched = schedulePages(model);
  const pageCount = sched.length;
  const pages = sched.map((schedule, pageNo) => {
    const prims = [...framePrims(pageNo), ...schedule];
    if (pageNo === 0) {
      prims.push(...infoPrims(model));
      if (!validTank(model)) prims.push(...placeholderPrims());
      if (validTank(model)) {
        const v = viewPrims(model, scale.denominator);
        prims.push(...v.plan, ...v.front, ...v.side);
      }
    }
    prims.push(...titleBlockPrims(model, scale, pageNo, pageCount));
    return prims;
  });
  return { pages, scale, issues: checkDrawing(model) };
}
