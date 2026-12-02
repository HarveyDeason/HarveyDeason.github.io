// Accepting a mark (assets/js/pid-approvals.js): what an approval is, how it is saved, and how it is applied to a check result. Invented names only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FORMAT, SCOPES, makeApproval, parseApprovals, serializeApprovals, addApproval, removeApproval, applyApprovals, scopeLabel } from '../assets/js/pid-approvals.js';

const HOSTILE = [null, undefined, 7, 'x', {}, [], [null, 3]];
const shapeA = o => ({ scope: 'drawing', drawing: 'D-1', rev: 'B', kind: 'shape', sig: 'aaaa0001-3', name: 'CAPPED END', was: 'not-standard', by: 'Sam', at: '2026-12-02T10:00:00.000Z', reason: 'Contractor cap', ...o });
const tagA = o => ({ scope: 'revision', drawing: 'D-1', rev: 'B', kind: 'tag', tag: '21-V-1', vkind: 'look', name: '21-V-1', by: 'Sam', at: '2026-12-02T10:00:00.000Z', reason: '', ...o });

test('makeApproval: a mark accepted for a scope, with who, when and why; the id is the same for the same thing accepted again', () => {
  const a = makeApproval(shapeA());
  assert.equal(a.scope, 'drawing'); assert.equal(a.kind, 'shape'); assert.equal(a.sig, 'aaaa0001-3'); assert.equal(a.rev, '');   // a drawing-wide acceptance has no revision
  assert.equal(a.by, 'Sam'); assert.equal(a.reason, 'Contractor cap'); assert.equal(a.drawing, 'D-1');
  assert.equal(a.id, makeApproval(shapeA({ by: 'Jo', reason: 'again' })).id);
  assert.notEqual(a.id, makeApproval(shapeA({ scope: 'revision' })).id);
  assert.equal(makeApproval(shapeA({ scope: 'project', drawing: 'D-9' })).drawing, '');   // a project-wide acceptance names no drawing
  assert.equal(makeApproval(tagA()).vkind, 'look');
});

test('makeApproval: nothing for an acceptance that could not be matched again, and text is trimmed and cut', () => {
  assert.equal(makeApproval(shapeA({ scope: 'galaxy' })), null);
  assert.equal(makeApproval(shapeA({ sig: '' })), null);             // no fingerprint, nothing to recognise it by
  assert.equal(makeApproval(shapeA({ kind: 'what' })), null);
  assert.equal(makeApproval(shapeA({ drawing: '' })), null);          // a drawing or revision scope needs the drawing
  assert.equal(makeApproval(tagA({ tag: '' })), null);
  assert.equal(makeApproval(tagA({ vkind: 'ok' })), null);            // a tag that is fine needs no acceptance
  assert.equal(makeApproval(tagA({ vkind: 'not-checked' })), null);
  assert.equal(makeApproval(shapeA({ reason: '  ' + 'r'.repeat(500) + '  ' })).reason.length, 200);
  assert.equal(makeApproval(shapeA({ by: 'b'.repeat(200) })).by.length, 60);
  for (const bad of HOSTILE) assert.equal(makeApproval(bad), null);
  assert.deepEqual(SCOPES, ['revision', 'drawing', 'project']);
});

test('serializeApprovals and parseApprovals: saved with the project, read back, broken entries dropped, a missing or newer file said so', () => {
  const list = [makeApproval(shapeA()), makeApproval(tagA())];
  const text = serializeApprovals('p-1', list), got = parseApprovals(text);
  assert.equal(got.ok, true); assert.equal(got.projectId, 'p-1'); assert.deepEqual(got.approvals, list);
  const dirty = JSON.parse(text); dirty.approvals.push({ scope: 'x' }, null, 7);
  assert.equal(parseApprovals(JSON.stringify(dirty)).approvals.length, 2);
  assert.deepEqual(parseApprovals(null), { ok: false, reason: 'missing' });
  assert.equal(parseApprovals('{').reason, 'unreadable');
  assert.equal(parseApprovals('[]').reason, 'invalid');
  assert.equal(parseApprovals(JSON.stringify({ format: FORMAT + 1, approvals: [] })).reason, 'newer');
  assert.equal(parseApprovals(JSON.stringify({ format: FORMAT, approvals: 'x' })).approvals.length, 0);
  for (const bad of [7, {}, []]) assert.equal(parseApprovals(bad).ok, false);
  assert.equal(JSON.parse(serializeApprovals('p-1', [])).format, FORMAT);
});

test('addApproval and removeApproval: accepting again replaces, undoing removes, the list is not changed in place', () => {
  const a = makeApproval(shapeA()), b = makeApproval(tagA()), a2 = makeApproval(shapeA({ reason: 'changed my mind' }));
  const one = addApproval([], a), two = addApproval(one, b), again = addApproval(two, a2);
  assert.equal(one.length, 1); assert.equal(two.length, 2); assert.equal(again.length, 2);
  assert.equal(again.find(x => x.id === a.id).reason, 'changed my mind');
  assert.equal(two.find(x => x.id === a.id).reason, 'Contractor cap');   // the earlier list is as it was
  assert.deepEqual(removeApproval(two, a.id).map(x => x.id), [b.id]);
  assert.equal(removeApproval(two, 'nope').length, 2);
  assert.deepEqual(addApproval(null, a), [a]); assert.deepEqual(removeApproval(null, 'x'), []);
  assert.deepEqual(addApproval(two, null), two);
});

const sample = () => ({ ok: true,
  verdicts: [{ tag: '21-V-1', verdict: 'look' }, { tag: '21-V-2', verdict: 'ok', symbol: 'BALL' }, { tag: '21-V-3', verdict: 'wrong-family', symbol: 'GADGET' }],
  shapes: [{ id: 0, verdict: 'not-standard', standard: false, sig: 'aaaa0001-3', box: [0, 0, 5, 5] }, { id: 1, verdict: 'not-identified', standard: false, sig: 'bbbb0002-4', box: [9, 0, 14, 5] },
    { id: 2, verdict: 'standard', standard: true, sig: 'cccc0003-5', box: [20, 0, 25, 5] }, { id: 3, verdict: 'not-standard', standard: false, box: [30, 0, 35, 5] }] });

test('applyApprovals: an accepted flagged mark becomes "accepted", remembering what it was and who accepted it; nothing else changes', () => {
  const r = sample(), got = applyApprovals(r, [makeApproval(shapeA({ scope: 'project' }))], { drawing: 'D-7', rev: 'A' });
  assert.equal(got.accepted, 1);
  assert.equal(got.result.shapes[0].verdict, 'accepted'); assert.equal(got.result.shapes[0].was, 'not-standard');
  assert.deepEqual(Object.keys(got.result.shapes[0].acceptedBy).sort(), ['at', 'by', 'id', 'reason', 'scope']);
  assert.equal(got.result.shapes[1].verdict, 'not-identified'); assert.equal(got.result.shapes[2].verdict, 'standard'); assert.equal(got.result.shapes[3].verdict, 'not-standard');
  assert.equal(r.shapes[0].verdict, 'not-standard');   // the check result itself is not changed
  assert.deepEqual(got.result.verdicts, r.verdicts);
});

test('applyApprovals: a revision acceptance is for that revision only, a drawing acceptance for that drawing, a project acceptance for every sheet', () => {
  const rev = makeApproval(shapeA({ scope: 'revision' })), dwg = makeApproval(shapeA({ scope: 'drawing' })), prj = makeApproval(shapeA({ scope: 'project' }));
  assert.equal(applyApprovals(sample(), [rev], { drawing: 'D-1', rev: 'B' }).accepted, 1);
  assert.equal(applyApprovals(sample(), [rev], { drawing: 'D-1', rev: 'C' }).accepted, 0);
  assert.equal(applyApprovals(sample(), [rev], { drawing: 'D-2', rev: 'B' }).accepted, 0);
  assert.equal(applyApprovals(sample(), [dwg], { drawing: 'D-1', rev: 'C' }).accepted, 1);
  assert.equal(applyApprovals(sample(), [dwg], { drawing: 'D-2', rev: 'B' }).accepted, 0);
  assert.equal(applyApprovals(sample(), [prj], { drawing: 'D-2', rev: 'Z' }).accepted, 1);
  const narrow = applyApprovals(sample(), [prj, dwg, rev], { drawing: 'D-1', rev: 'B' });
  assert.equal(narrow.result.shapes[0].acceptedBy.scope, 'revision');   // the narrowest that applies is the one shown
});

test('applyApprovals: a different shape, or one with no fingerprint, or a standard one, is never accepted by it', () => {
  const other = makeApproval(shapeA({ sig: 'zzzz9999-1', scope: 'project' }));
  assert.equal(applyApprovals(sample(), [other], { drawing: 'D-1', rev: 'B' }).accepted, 0);
  const all = [makeApproval(shapeA({ scope: 'project' })), makeApproval(shapeA({ scope: 'project', sig: 'cccc0003-5' })), makeApproval(shapeA({ scope: 'project', sig: 'bbbb0002-4' }))];
  const got = applyApprovals(sample(), all, { drawing: 'D-1', rev: 'B' });
  assert.deepEqual(got.result.shapes.map(s => s.verdict), ['accepted', 'accepted', 'standard', 'not-standard']);   // the standard one stays standard
});

test('applyApprovals: a tag is accepted only for the kind of verdict it was accepted for', () => {
  const look = makeApproval(tagA({ scope: 'project', vkind: 'look' }));
  const got = applyApprovals(sample(), [look], { drawing: 'D-1', rev: 'B' });
  assert.equal(got.result.verdicts[0].verdict, 'accepted'); assert.equal(got.result.verdicts[0].was, 'look');
  assert.equal(got.result.verdicts[1].verdict, 'ok');
  const changed = sample(); changed.verdicts[0].verdict = 'wrong-family';   // it now fails in a different way: not accepted
  assert.equal(applyApprovals(changed, [look], { drawing: 'D-1', rev: 'B' }).accepted, 0);
});

test('applyApprovals: with nothing to apply the very same result comes back; rubbish never throws', () => {
  const r = sample();
  assert.equal(applyApprovals(r, [], { drawing: 'D-1', rev: 'B' }).result, r);
  assert.equal(applyApprovals(r, [makeApproval(shapeA({ sig: 'q-1' }))], { drawing: 'D-1', rev: 'B' }).result, r);
  for (const bad of HOSTILE) { assert.doesNotThrow(() => applyApprovals(bad, [makeApproval(shapeA())], { drawing: 'D-1', rev: 'B' })); assert.doesNotThrow(() => applyApprovals(r, bad, bad)); }
  assert.deepEqual(applyApprovals({ ok: true }, [makeApproval(shapeA())], { drawing: 'D-1', rev: 'B' }).accepted, 0);
});

test('scopeLabel: in words', () => {
  assert.equal(scopeLabel({ scope: 'revision' }), 'this revision'); assert.equal(scopeLabel({ scope: 'drawing' }), 'this drawing'); assert.equal(scopeLabel({ scope: 'project' }), 'this project');
  assert.equal(scopeLabel({}), ''); assert.equal(scopeLabel(null), '');
});
