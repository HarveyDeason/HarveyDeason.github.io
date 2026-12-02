// A symbol check saved with its sheet (assets/js/pid-sheet-check-store.js): the file name, the record, and whether a saved result is still good.
// Invented names only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FORMAT, checkFileName, makeCheckRecord, parseCheckRecord, checkFreshness, staleNote } from '../assets/js/pid-sheet-check-store.js';

const HOSTILE = [null, undefined, 7, 'x', {}, [], [null, 3]];
const base = () => ({ projectId: 'p-1', drawing: 'SP51-AAA-52-XX-G-P-4002', rev: 'C03', savedAt: '2026-12-02T10:00:00.000Z', savedBy: 'Sam', pdfHash: 'abc123', stdKey: 'std-1', status: 'text', tagsKey: '[1]', pages: 1,
  viewportTransform: [1, 0, 0, -1, 0, 1684], pageSize: [2384, 1684], result: { ok: true, verdicts: [], shapes: [], symbols: [] } });

test('checkFileName: the drawing and revision, safe as a file name, in the same form as the archived PDF', () => {
  assert.equal(checkFileName('SP51-AAA-52-XX-G-P-4002', 'C03'), 'SP51-AAA-52-XX-G-P-4002_C03.json');
  assert.equal(checkFileName('A/B:C*D', 'x?y'), 'A-B-C-D_x-y.json');
  assert.equal(checkFileName('A', ''), 'A_.json');
  for (const bad of HOSTILE) assert.equal(typeof checkFileName(bad, bad), 'string');
  assert.ok(!checkFileName('..', '..').includes('/'));
});

test('makeCheckRecord: a finished check with everything needed to draw its boxes again, and who saved it and when', () => {
  const r = makeCheckRecord(base());
  assert.equal(r.format, FORMAT); assert.equal(r.drawing, 'SP51-AAA-52-XX-G-P-4002'); assert.equal(r.pdfHash, 'abc123'); assert.deepEqual(r.pageSize, [2384, 1684]);
  assert.equal(r.savedBy, 'Sam'); assert.deepEqual(r.result, base().result);
});

test('makeCheckRecord: nothing is saved for a check that hit its time limit, or that cannot be drawn again, or has no way to tell the sheet again', () => {
  assert.equal(makeCheckRecord({ ...base(), result: { ok: true, timedOut: true } }), null);
  assert.equal(makeCheckRecord({ ...base(), result: { ok: false } }), null);
  assert.equal(makeCheckRecord({ ...base(), viewportTransform: [1, 0, 0] }), null);
  assert.equal(makeCheckRecord({ ...base(), pageSize: null }), null);
  assert.equal(makeCheckRecord({ ...base(), pdfHash: '' }), null);
  assert.equal(makeCheckRecord({ ...base(), drawing: '' }), null);
  for (const bad of HOSTILE) assert.equal(makeCheckRecord(bad), null);
});

test('parseCheckRecord: a saved record reads back; a missing, broken, nameless or newer file is said so', () => {
  const r = makeCheckRecord(base());
  const got = parseCheckRecord(JSON.stringify(r));
  assert.equal(got.ok, true); assert.deepEqual(got.record, r);
  assert.deepEqual(parseCheckRecord(null), { ok: false, reason: 'missing' });
  assert.deepEqual(parseCheckRecord(undefined), { ok: false, reason: 'missing' });
  assert.equal(parseCheckRecord('{').reason, 'unreadable');
  assert.equal(parseCheckRecord('[]').reason, 'invalid');
  assert.equal(parseCheckRecord(JSON.stringify({ ...r, pdfHash: '' })).reason, 'invalid');
  assert.equal(parseCheckRecord(JSON.stringify({ ...r, result: null })).reason, 'invalid');
  assert.equal(parseCheckRecord(JSON.stringify({ ...r, format: FORMAT + 1 })).reason, 'newer');
  for (const bad of [7, {}, []]) assert.equal(parseCheckRecord(bad).ok, false);
});

test('checkFreshness: the same sheet, standard, words and tags is fresh; a changed standard, words or tags makes it stale; another sheet or project is not this one', () => {
  const r = makeCheckRecord(base()), now = { projectId: 'p-1', pdfHash: 'abc123', stdKey: 'std-1', status: 'text', tagsKey: '[1]', pages: 1 };
  assert.deepEqual(checkFreshness(r, now), { state: 'fresh', changed: [] });
  assert.deepEqual(checkFreshness(r, { ...now, stdKey: 'std-2' }), { state: 'stale', changed: ['standard'] });
  assert.deepEqual(checkFreshness(r, { ...now, status: 'comments', tagsKey: '[1,2]' }), { state: 'stale', changed: ['words', 'tags'] });
  assert.deepEqual(checkFreshness(r, { ...now, pdfHash: 'zzz' }), { state: 'other', changed: ['sheet'] });
  assert.deepEqual(checkFreshness(r, { ...now, pages: 2 }), { state: 'other', changed: ['sheet'] });
  assert.deepEqual(checkFreshness(r, { ...now, projectId: 'p-2' }), { state: 'other', changed: ['project'] });
  assert.equal(checkFreshness(makeCheckRecord({ ...base(), projectId: '' }), { ...now, projectId: '' }).state, 'fresh');   // a plain register has no project
  for (const bad of HOSTILE) assert.equal(checkFreshness(bad, now).state, 'other');
  assert.equal(checkFreshness(r, null).state, 'other');
});

test('staleNote: what changed since the check, in words, and what to do', () => {
  assert.equal(staleNote(['standard']), 'Checked against an earlier version of the standard. Run Check symbols again to bring it up to date.');
  assert.match(staleNote(['words', 'tags']), /how the words on the sheet are read and the tags on it/);
  assert.equal(staleNote([]), '');
  assert.equal(staleNote(null), '');
});
