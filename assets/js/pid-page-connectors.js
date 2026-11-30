// assets/js/pid-page-connectors.js
// Finding page connectors from their drawn shape. A page connector is a box with a pointed end (a "home plate"), much longer than wide, that
// carries a line on to another sheet. The symbol check finds the legend's PROCESS CONTINUATION MARKER by matching it, so a connector drawn at
// another size or shape is not found by it, and would pass unremarked. This finds them whatever their size, so each can be judged.
//
// Pure: no DOM, no files. Reads the sheet's drawn paths ({ segs: [x0, y0, x1, y1, ...] }), top-left points.
const arr = x => (Array.isArray(x) ? x : []);
const isNum = x => typeof x === 'number' && Number.isFinite(x);
const JOIN = 0.6;          // points: edges meeting this closely are joined, or this share (JOIN_REL) of the longer of the two, whichever is more
const JOIN_REL = 0.03;     // (a sheet printed small is read scaled up, and the edges of a real drawing miss each other by a few hundredths of a point)
const MIN_LONG = 30;       // points: shorter than this is not a connector
const MIN_ASPECT = 2.5;    // a connector is at least this many times longer than wide
const APEX_MID = 0.2;      // the point is within this share of the width from the middle line
const SHOULDER = 0.8;      // points: the corners at the base of the point sit on the box's edges, this closely, or this share (SHOULDER_REL) of the width
const SHOULDER_REL = 0.08;
const TIP_MIN = 0.2, TIP_MAX = 1.5;   // the point's length, in widths

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lenOf = s => Math.hypot(s[2] - s[0], s[3] - s[1]);
const meets = (a, b, s, t) => dist(a, b) <= Math.max(JOIN, JOIN_REL * Math.max(lenOf(s), lenOf(t)));

// The corners of a closed chain of edges: where the direction changes.
function corners(chain) {
  const pts = chain.map(s => [s[0], s[1]]), out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
    const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]], lu = Math.hypot(u[0], u[1]), lv = Math.hypot(v[0], v[1]);
    if (lu > 0 && lv > 0 && Math.abs(u[0] * v[1] - u[1] * v[0]) / (lu * lv) > 0.05) out.push(b);
  }
  return out;
}

// A home plate from its five corners: { box, w, h } (w the long side) or null.
function plate(pts) {
  if (pts.length !== 5) return null;
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), W = x1 - x0, H = y1 - y0;
  const lengthwise = W >= H;
  // Work with the long axis as x: swap the axes when it is y.
  const p = lengthwise ? pts : pts.map(q => [q[1], q[0]]);
  const long = Math.max(W, H), short = Math.min(W, H);
  if (long < MIN_LONG || long < MIN_ASPECT * short || !(short > 0)) return null;
  const lo = Math.min(...p.map(q => q[0])), hi = Math.max(...p.map(q => q[0])), top = Math.min(...p.map(q => q[1])), bottom = Math.max(...p.map(q => q[1]));
  const near = Math.max(SHOULDER, SHOULDER_REL * short);
  const atLo = p.filter(q => q[0] - lo <= near), atHi = p.filter(q => hi - q[0] <= near);
  // One end is flat (two corners on it), the other pointed (one corner, the apex).
  const flat = atLo.length === 2 && atHi.length === 1 ? atLo : atHi.length === 2 && atLo.length === 1 ? atHi : null;
  const apex = flat === atLo ? atHi[0] : atLo[0];
  if (!flat || !apex) return null;
  if (Math.abs(flat[0][1] - flat[1][1]) < 0.8 * short) return null;                       // the flat end spans the width
  if (Math.abs(apex[1] - (top + bottom) / 2) > APEX_MID * short) return null;             // the point is on the middle line
  const shoulders = p.filter(q => q !== apex && !flat.includes(q));
  if (shoulders.length !== 2 || !shoulders.every(q => Math.min(Math.abs(q[1] - top), Math.abs(q[1] - bottom)) <= near)) return null;
  if (Math.abs(shoulders[0][0] - shoulders[1][0]) > near) return null;                // the shoulders stand on one line across the box
  const tip = Math.abs(apex[0] - shoulders[0][0]);
  if (tip < TIP_MIN * short || tip > TIP_MAX * short) return null;
  return { box: [x0, y0, x1, y1], w: long, h: short };
}

/**
 * The page connectors among a sheet's drawn paths: [{ box: [x0, y0, x1, y1], w, h }] (w the length, h the width, points). A closed outline of
 * five corners with a pointed end, at least 30 pt long and 2.5 times longer than wide. An outline drawn in pieces still counts when its
 * edges meet end to end, in order. Never throws.
 */
export function findConnectors(paths) {
  const out = [];
  try {
    let chain = [];
    for (const p of arr(paths)) {
      const g = p && typeof p === 'object' ? arr(p.segs) : [];
      for (let i = 0; i + 3 < g.length; i += 4) {
        const s = [g[i], g[i + 1], g[i + 2], g[i + 3]];
        if (!s.every(isNum)) { chain = []; continue; }
        if (chain.length && !meets([chain[chain.length - 1][2], chain[chain.length - 1][3]], [s[0], s[1]], chain[chain.length - 1], s)) chain = [];
        chain.push(s);
        if (chain.length >= 5 && chain.length <= 40 && meets([chain[0][0], chain[0][1]], [s[2], s[3]], chain[0], s)) {
          const r = plate(corners(chain));
          if (r) out.push(r);
          chain = [];
        } else if (chain.length > 40) chain = [];
      }
    }
  } catch { /* what was found stands */ }
  return out;
}
