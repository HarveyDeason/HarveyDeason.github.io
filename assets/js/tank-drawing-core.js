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
