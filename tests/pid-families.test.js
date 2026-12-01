// Family matching for the register's Sheets list and clash check. Invented drawing names only.
// `legacy` is the page's original algorithm, kept here as the reference: the module must give exactly its answers, only faster.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expandPatterns, familyIndex, isRealClash, checkedFamilies, explainClash } from '../assets/js/pid-families.js';

function legacy(patterns, allDrawings) {
  const matched = new Set();
  patterns.forEach(pat => {
    pat = pat.trim().toUpperCase();
    if (!pat) return;
    const rangeMatch = pat.match(/^([A-Z]+)(\d+)-(?:[A-Z]+)?(\d+)$/);
    if (rangeMatch) {
      const prefix = rangeMatch[1], from = parseInt(rangeMatch[2]), to = parseInt(rangeMatch[3]);
      allDrawings.forEach(d => {
        const dm = d.toUpperCase().match(new RegExp('^' + prefix + '(\\d+)'));
        if (dm) { const n = parseInt(dm[1]); if (n >= from && n <= to) matched.add(d); }
      });
      return;
    }
    allDrawings.forEach(d => { if (d.toUpperCase().startsWith(pat) || d.toUpperCase().includes(pat)) matched.add(d); });
  });
  return matched;
}

const NAMES = ['SP51', 'SP52', 'SP60', 'sp70', 'D100-ATKI-52-TT-G-P-4024', 'D100-ATKI-52-TT-G-P-4030', 'PS12-A', 'PS13-B', 'XX1', 'Q9', 'FOO BAR'];
const PATTERN_SETS = [['SP51-SP60'], ['SP5'], ['sp'], ['ps12', 'ps13'], ['4024'], ['SP50-SP55', 'Q'], ['  XX  '], [''], [], ['SP51-60'], ['NOPE'], ['(', '[a-z]+', '.*'], ['SP5-SP6'], ['4030', 'FOO BAR']];

test('expandPatterns gives exactly the original answers: ranges, prefixes, anywhere-in-name, case, blanks, regex characters', () => {
  for (const p of PATTERN_SETS) assert.deepEqual([...expandPatterns(p, NAMES)].sort(), [...legacy(p, NAMES)].sort(), JSON.stringify(p));
});

test('a larger invented set agrees with the original on every pattern set', () => {
  const names = []; for (let f = 0; f < 30; f++) for (let i = 0; i < 20; i++) names.push((f % 3 ? 'P' : 'Q') + String(f).padStart(2, '0') + '-' + String(i).padStart(3, '0'));
  for (const p of [['P05-P12'], ['Q'], ['P1'], ['-00'], ['P20-Q29'], ['Q03-P09']]) assert.deepEqual([...expandPatterns(p, names)].sort(), [...legacy(p, names)].sort(), JSON.stringify(p));
});

test('familyIndex: members are every match; the owner of a drawing is the first family that claims it; unclaimed drawings have none', () => {
  const families = [{ id: 'a', name: 'A', patterns: ['SP5'] }, { id: 'b', name: 'B', patterns: ['SP51', 'SP60'] }, { id: 'c', name: 'C', patterns: [] }];
  const idx = familyIndex(families, NAMES);
  assert.deepEqual([...idx.members.get('a')].sort(), ['SP51', 'SP52']);
  assert.deepEqual([...idx.members.get('b')].sort(), ['SP51', 'SP60']);
  assert.deepEqual([...idx.members.get('c')], []);
  assert.equal(idx.owner.get('SP51'), 'a', 'first family keeps it');
  assert.equal(idx.owner.get('SP60'), 'b');
  assert.equal(idx.owner.has('Q9'), false);
});

test('hostile input never throws and gives empty answers', () => {
  for (const bad of [null, undefined, 7, 'x', [null], [{}], [{ id: 'a', patterns: 'x' }], [{ id: 'a', patterns: [null, 4] }]]) {
    assert.doesNotThrow(() => familyIndex(bad, NAMES));
    assert.doesNotThrow(() => familyIndex([{ id: 'a', patterns: ['SP'] }], bad));
  }
  assert.deepEqual([...expandPatterns(null, NAMES)], []);
  assert.deepEqual([...expandPatterns(['SP'], null)], []);
});

test('it is fast: 800 drawings, 40 families of 3 patterns, resolved in well under a second', () => {
  const names = []; for (let i = 0; i < 800; i++) names.push('P' + String(i % 40).padStart(2, '0') + '-' + String(i).padStart(4, '0'));
  const families = []; for (let f = 0; f < 40; f++) families.push({ id: 'f' + f, name: 'F' + f, patterns: ['P' + String(f).padStart(2, '0') + '-', 'XQ' + f + '-1-5', 'ZZ' + f] });
  const t = performance.now(); const idx = familyIndex(families, names); const ms = performance.now() - t;
  assert.equal(idx.owner.size, 800);
  assert.ok(ms < 500, 'took ' + Math.round(ms) + ' ms');
});

// ── Which repeated tags are real clashes ─────────────────────────────────────
// A tag on several drawings of ONE family is expected (standard designs repeat their tags) unless that family is set to find clashes
// (a project's drawings do not repeat tags). A tag across families, or on a drawing in no family, is always a clash.
test('checkedFamilies: the ids of the families set to find clashes inside them', () => {
  assert.deepEqual([...checkedFamilies([{ id: 'a', checkClashes: true }, { id: 'b' }, { id: 'c', checkClashes: false }, { id: 7, checkClashes: true }])].sort(), ['7', 'a']);
  for (const bad of [null, undefined, 7, 'x', {}, [null, 3, 'x']]) assert.deepEqual([...checkedFamilies(bad)], []);
});
test('isRealClash: one drawing is no clash; repeats inside a family are expected unless that family finds clashes', () => {
  const none = checkedFamilies([{ id: 'std' }, { id: 'proj', checkClashes: true }]);
  assert.equal(isRealClash(['std'], none), false);
  assert.equal(isRealClash([], none), false);
  assert.equal(isRealClash(['std', 'std'], none), false);        // a standard family: expected repeats
  assert.equal(isRealClash(['proj', 'proj'], none), true);       // a project family: the repeat is a clash
  assert.equal(isRealClash(['proj', 'proj', 'proj'], none), true);
});
test('isRealClash: across families, or on a drawing in no family, is always a clash', () => {
  const none = checkedFamilies([{ id: 'std' }, { id: 'proj', checkClashes: true }]);
  assert.equal(isRealClash(['std', 'proj'], none), true);
  assert.equal(isRealClash(['std', null], none), true);
  assert.equal(isRealClash([null, null], none), true);
  assert.equal(isRealClash(['std', 'other'], none), true);
});
test('isRealClash: hostile input never throws and is no clash', () => {
  for (const bad of [null, undefined, 7, 'x', {}]) assert.equal(isRealClash(bad, new Set()), false);
  assert.equal(isRealClash(['a', 'a'], null), false);
  assert.equal(isRealClash(['a', 'a'], ['a']), true);   // an array of ids stands for a set
});

// ── Saying why a repeated tag is, or is not, a clash ─────────────────────────
const at = (drawing, famId, famName) => ({ drawing, famId: famId || null, famName: famName || '' });
test('explainClash: all in one family that expects repeats: not a clash, and it says which family', () => {
  const r = explainClash('21-V-1', [at('A', 'f1', 'Std'), at('B', 'f1', 'Std')], new Set());
  assert.equal(r.real, false);
  assert.ok(r.text.includes('21-V-1 is on 2 drawings') && r.text.includes('A (family Std)') && r.text.includes('B (family Std)'), r.text);
  assert.ok(/not a clash/i.test(r.text) && r.text.includes('Std'), r.text);
});

test('explainClash: all in one family that is set to find clashes inside it: a clash, and it says to untick it', () => {
  const r = explainClash('21-V-1', [at('A', 'f1', 'Proj'), at('B', 'f1', 'Proj')], new Set(['f1']));
  assert.equal(r.real, true);
  assert.ok(/set to (find|report)/i.test(r.text) && /untick/i.test(r.text) && r.text.includes('Proj'), r.text);
});

test('explainClash: a drawing in no family makes it a clash, and names the drawings in no family', () => {
  const r = explainClash('21-V-1', [at('A', 'f1', 'Std'), at('B', 'f1', 'Std'), at('OTHER-1'), at('OTHER-2')], new Set());
  assert.equal(r.real, true);
  assert.ok(r.text.includes('OTHER-1 (no family)') && /in no family/i.test(r.text) && /OTHER-1, OTHER-2/.test(r.text), r.text);
});

test('explainClash: drawings of different families make it a clash, and names the families', () => {
  const r = explainClash('21-V-1', [at('A', 'f1', 'Std'), at('B', 'f2', 'Other std')], new Set());
  assert.equal(r.real, true);
  assert.ok(/different families/i.test(r.text) && r.text.includes('Std') && r.text.includes('Other std'), r.text);
});

test('explainClash: it agrees with isRealClash in every case, long lists are cut, and hostile input never throws', () => {
  const sets = [new Set(), new Set(['f1'])];
  const cases = [[at('A', 'f1', 'S'), at('B', 'f1', 'S')], [at('A', 'f1', 'S'), at('B')], [at('A'), at('B')], [at('A', 'f1', 'S'), at('B', 'f2', 'T')], [at('A', 'f1', 'S'), at('A', 'f1', 'S')]];
  for (const ent of cases) for (const checked of sets) assert.equal(explainClash('T', ent, checked).real, isRealClash(ent.map(e => e.famId), checked), JSON.stringify([ent, [...checked]]));
  const many = Array.from({ length: 30 }, (_, i) => at('D' + i, 'f1', 'S'));
  const t = explainClash('T', many, new Set()).text;
  assert.ok(t.includes('30 drawings') && /and 2[0-9] more|and 22 more/.test(t) && t.split('\n').length < 20, t);
  for (const bad of [null, undefined, 7, 'x', {}, [null, 3, { drawing: 4 }]]) { const r = explainClash('T', bad, null); assert.equal(typeof r.text, 'string'); assert.equal(typeof r.real, 'boolean'); }
});

test('explainClash: a tag repeated on one drawing says so', () => {
  const r = explainClash('21-V-1', [at('A'), at('A')], new Set());
  assert.equal(r.real, true);
  assert.ok(/more than once/i.test(r.text) && r.text.includes('A'), r.text);
});
