// Projects (assets/js/pid-projects.js): ids, names, file shapes, folder classification, the two leak guards, summaries, portfolio rows.
// Invented names only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newId, safeFolderName, isDuplicateName, makeProject, parseProject, makeWorkspace, parseWorkspace, renameProject,
  classifyFolder, checkProjectId, saveGuard, summaryFrom, parseSummary, portfolioRows,
  chooseProject, lastProjectKey, memoryOwner, needsReset, stampRegister, needsStamp,
  freshFamilies, starterRegister, COPY_LIBRARY, isSafeEntryName,
  canDeleteProject, confirmMatches, adoptedId,
  formatWhen, savedLine, checkLine, reportTotals,
} from '../assets/js/pid-projects.js';

const HOSTILE = [null, undefined, 7, 'x', {}, [], [null, 3]];

// ── Task 1: ids, names, file shapes ──────────────────────────────────────────
test('newId: prefix, 16 hex characters, from the random source given, different each time by default', () => {
  assert.equal(newId('p', () => [0, 1, 2, 3, 4, 5, 6, 7]), 'p-0001020304050607');
  assert.match(newId(), /^p-[0-9a-f]{16}$/);
  assert.match(newId('w'), /^w-[0-9a-f]{16}$/);
  assert.notEqual(newId(), newId());
});

test('safeFolderName: removes what Windows refuses, trims dots and spaces, avoids reserved names, never empty, at most 60 characters', () => {
  assert.equal(safeFolderName('Site A'), 'Site A');
  assert.equal(safeFolderName('Site: A/B?'), 'Site AB');
  assert.equal(safeFolderName('  ..Site A..  '), 'Site A');
  assert.equal(safeFolderName('CON'), 'CON (project)');
  assert.equal(safeFolderName('com1'), 'com1 (project)');
  for (const bad of ['', null, 7, {}, '???', undefined]) assert.equal(safeFolderName(bad), 'Project');
  assert.ok(safeFolderName('x'.repeat(100)).length <= 60);
  assert.equal(safeFolderName('Würzburg'), 'Würzburg');
});

test('safeFolderName: unique among existing folders, ignoring case', () => {
  assert.equal(safeFolderName('site a', ['Site A']), 'site a (2)');
  assert.equal(safeFolderName('Site A', ['Site A', 'Site A (2)']), 'Site A (3)');
  assert.equal(safeFolderName('Site B', ['Site A']), 'Site B');
  assert.equal(safeFolderName('Site A', 'x'), 'Site A');
});

test('isDuplicateName: ignores case and surrounding spaces; hostile input is no duplicate', () => {
  assert.equal(isDuplicateName(' site a ', ['Site A']), true);
  assert.equal(isDuplicateName('Site B', ['Site A']), false);
  for (const bad of HOSTILE) { assert.equal(isDuplicateName(bad, ['Site A']), false); assert.equal(isDuplicateName('Site A', bad), false); }
});

test('makeProject and parseProject round-trip; broken, nameless, idless and newer files are not ok', () => {
  const p = makeProject({ id: 'p-1', name: 'Site A', now: '2026-12-01T10:00:00.000Z' });
  assert.deepEqual(p, { format: 1, id: 'p-1', name: 'Site A', createdAt: '2026-12-01T10:00:00.000Z', renamedAt: '2026-12-01T10:00:00.000Z' });
  const r = parseProject(JSON.stringify(p));
  assert.equal(r.ok, true); assert.deepEqual(r.project, p);
  assert.equal(parseProject('{').ok, false);
  assert.equal(parseProject('{').reason, 'unreadable');
  assert.equal(parseProject('{"format":1,"id":"p-1"}').reason, 'invalid');
  assert.equal(parseProject('{"format":1,"name":"A"}').reason, 'invalid');
  assert.equal(parseProject('{"format":2,"id":"p-1","name":"A"}').reason, 'newer');
  for (const bad of HOSTILE) assert.equal(parseProject(bad).ok, false);
});

test('makeWorkspace and parseWorkspace behave the same way', () => {
  const w = makeWorkspace({ id: 'w-1', name: 'Wessex', now: '2026-12-01T10:00:00.000Z' });
  assert.equal(w.format, 1); assert.equal(w.id, 'w-1'); assert.equal(w.name, 'Wessex');
  const r = parseWorkspace(JSON.stringify(w));
  assert.equal(r.ok, true); assert.deepEqual(r.workspace, w);
  assert.equal(parseWorkspace('{"format":3,"id":"w-1","name":"x"}').reason, 'newer');
  assert.equal(parseWorkspace('{').reason, 'unreadable');
  for (const bad of HOSTILE) assert.equal(parseWorkspace(bad).ok, false);
});

test('renameProject: new trimmed name, the id kept, the original untouched; empty or hostile refused', () => {
  const p = makeProject({ id: 'p-1', name: 'Site A', now: 't0' });
  const r = renameProject(p, '  New name  ', 't1');
  assert.equal(r.ok, true);
  assert.equal(r.project.name, 'New name'); assert.equal(r.project.renamedAt, 't1'); assert.equal(r.project.id, 'p-1'); assert.equal(r.project.createdAt, 't0');
  assert.equal(p.name, 'Site A'); assert.equal(p.renamedAt, 't0');
  assert.equal(renameProject(p, '', 't1').reason, 'empty');
  assert.equal(renameProject(p, '   ', 't1').reason, 'empty');
  assert.equal(renameProject(p, 'x'.repeat(200), 't1').project.name.length, 80);
  assert.equal(renameProject(p, 'A\u0000B\u0007C', 't1').project.name, 'ABC');
  for (const bad of HOSTILE) assert.equal(renameProject(bad, 'x', 't1').ok, false);
});

// ── Task 2: classifying a connected folder ───────────────────────────────────
const proj = (id, name) => parseProject(JSON.stringify(makeProject({ id, name, now: 't' })));
const sub = (name, o = {}) => ({ name, hasRegister: !!o.register, project: o.project || null });
const facts = o => Object.assign({ hasWorkspaceJson: false, hasRegisterHere: false, hasHubDataHere: false, projectHere: null, subfolders: [] }, o);

test('classifyFolder: a register here with no hub and no markers is a single project, as today; an empty folder is empty', () => {
  const r = classifyFolder(facts({ hasRegisterHere: true }));
  assert.equal(r.kind, 'single'); assert.deepEqual(r.projects, []);
  assert.equal(classifyFolder(facts()).kind, 'empty');
});

test('classifyFolder: a hub folder whose register is in an unmarked subfolder offers it for adoption', () => {
  const r = classifyFolder(facts({ hasHubDataHere: true, subfolders: [sub('P&ID Register', { register: true }), sub('Other')] }));
  assert.equal(r.kind, 'workspace'); assert.deepEqual(r.unmarked, ['P&ID Register']); assert.deepEqual(r.projects, []); assert.equal(r.unmarkedRoot, false);
});

test('classifyFolder: a register beside hub-data.json is offered as the root project; once adopted it is project one', () => {
  const before = classifyFolder(facts({ hasHubDataHere: true, hasRegisterHere: true }));
  assert.equal(before.kind, 'workspace'); assert.equal(before.unmarkedRoot, true); assert.deepEqual(before.projects, []);
  const after = classifyFolder(facts({ hasHubDataHere: true, hasRegisterHere: true, projectHere: proj('p-1', 'Site A') }));
  assert.equal(after.unmarkedRoot, false);
  assert.deepEqual(after.projects, [{ folder: '', id: 'p-1', name: 'Site A', root: true }]);
});

test('classifyFolder: projects are listed root first, then by folder name ignoring case', () => {
  const r = classifyFolder(facts({
    hasWorkspaceJson: true, projectHere: proj('p-0', 'Root'),
    subfolders: [sub('beta', { project: proj('p-2', 'B') }), sub('Alpha', { project: proj('p-1', 'A') }), sub('gamma', { project: proj('p-3', 'G') })],
  }));
  assert.equal(r.kind, 'workspace');
  assert.deepEqual(r.projects.map(p => p.folder), ['', 'Alpha', 'beta', 'gamma']);
});

test('classifyFolder: a marked and an unmarked subfolder are told apart', () => {
  const r = classifyFolder(facts({ hasWorkspaceJson: true, subfolders: [sub('a', { register: true, project: proj('p-1', 'A') }), sub('b', { register: true })] }));
  assert.equal(r.projects.length, 1); assert.deepEqual(r.unmarked, ['b']);
});

test('classifyFolder: a project file made by a newer version, or unreadable, is refused and not listed', () => {
  const newer = parseProject('{"format":9,"id":"p-1","name":"A"}'), broken = parseProject('{');
  const r = classifyFolder(facts({ hasWorkspaceJson: true, subfolders: [sub('a', { project: newer }), sub('b', { project: broken }), sub('c', { project: proj('p-3', 'C') })] }));
  assert.deepEqual(r.projects.map(p => p.folder), ['c']);
  assert.deepEqual(r.refused, [{ folder: 'a', reason: 'newer' }, { folder: 'b', reason: 'unreadable' }]);
});

test('classifyFolder: two projects with the same id (a copied folder) are both listed and the id is reported once', () => {
  const r = classifyFolder(facts({ hasWorkspaceJson: true, subfolders: [sub('a', { project: proj('p-1', 'A') }), sub('a copy', { project: proj('p-1', 'A') }), sub('c', { project: proj('p-3', 'C') })] }));
  assert.equal(r.projects.length, 3); assert.deepEqual(r.duplicateIds, ['p-1']);
});

test('classifyFolder: a register folder with no hub that has a subfolder holding a register stays single, as before', () => {
  const r = classifyFolder(facts({ hasRegisterHere: true, subfolders: [sub('old', { register: true })] }));
  assert.equal(r.kind, 'single'); assert.deepEqual(r.unmarked, []);
});

test('classifyFolder: a hub folder with no register anywhere is an empty workspace to start in', () => {
  const r = classifyFolder(facts({ hasHubDataHere: true }));
  assert.equal(r.kind, 'workspace'); assert.deepEqual(r.projects, []); assert.deepEqual(r.unmarked, []);
});

test('classifyFolder: hostile facts never throw and give the empty answer', () => {
  for (const bad of [...HOSTILE, { subfolders: 'x' }, { subfolders: [null, 3, {}, { name: 7 }] }, { projectHere: 'x' }]) {
    let r; assert.doesNotThrow(() => { r = classifyFolder(bad); });
    assert.equal(r.kind, 'empty'); assert.deepEqual(r.projects, []); assert.deepEqual(r.unmarked, []); assert.deepEqual(r.refused, []);
  }
});

// ── Task 3: the guards ───────────────────────────────────────────────────────
test('checkProjectId: the same id passes; a different one is refused; a register with no id passes and is to be re-stamped', () => {
  assert.deepEqual(checkProjectId('p-1', 'p-1'), { ok: true });
  assert.deepEqual(checkProjectId('p-1', 'p-2'), { ok: false, reason: 'other-project' });
  assert.deepEqual(checkProjectId('p-1', undefined), { ok: true, restamp: true });
  assert.deepEqual(checkProjectId('p-1', ''), { ok: true, restamp: true });
  assert.deepEqual(checkProjectId('p-1', 7), { ok: true, restamp: true });
});

test('checkProjectId: with no project (a single register) a stamped register is refused', () => {
  assert.deepEqual(checkProjectId(null, undefined), { ok: true });
  assert.deepEqual(checkProjectId(null, 'p-2'), { ok: false, reason: 'other-project' });
});

test('saveGuard: a save started for another project than the current one is refused, whatever is on disk', () => {
  assert.deepEqual(saveGuard({ startedFor: 'p-1', current: 'p-1', onDisk: 'p-1' }), { ok: true });
  assert.deepEqual(saveGuard({ startedFor: 'p-1', current: 'p-2', onDisk: 'p-2' }), { ok: false, reason: 'switched' });
  assert.deepEqual(saveGuard({ startedFor: 'p-1', current: 'p-2', onDisk: 'p-1' }), { ok: false, reason: 'switched' });
  assert.deepEqual(saveGuard({ startedFor: 'p-1', current: null, onDisk: 'p-1' }), { ok: false, reason: 'switched' });
});

test('saveGuard: the right project but another project’s register on disk is refused; no id on disk passes with a re-stamp', () => {
  assert.deepEqual(saveGuard({ startedFor: 'p-2', current: 'p-2', onDisk: 'p-1' }), { ok: false, reason: 'other-project' });
  assert.deepEqual(saveGuard({ startedFor: 'p-2', current: 'p-2' }), { ok: true, restamp: true });
});

test('saveGuard: hostile input is refused and never throws', () => {
  for (const bad of HOSTILE) { let r; assert.doesNotThrow(() => { r = saveGuard(bad); }); assert.equal(r.ok, false); }
});

// ── Task 4: summaries and the portfolio rows ─────────────────────────────────
const good = (o = {}) => summaryFrom(Object.assign({ projectId: 'p-1', savedAt: '2026-12-01T10:00:00.000Z', savedBy: 'Sam', drawings: 12, tags: 340, clashes: 2, review: 5, sheetsChecked: 9, sheetsTotal: 12, redShapes: 4 }, o));

test('summaryFrom: counts are whole non-negative numbers, the name is trimmed and cut, no project id gives null', () => {
  const s = good({ drawings: 3.9, tags: -4, clashes: NaN, review: 'x', sheetsChecked: Infinity, savedBy: '  ' + 'n'.repeat(80) + '  ' });
  assert.equal(s.format, 1); assert.equal(s.drawings, 3); assert.equal(s.tags, 0); assert.equal(s.clashes, 0); assert.equal(s.review, 0); assert.equal(s.sheetsChecked, 0);
  assert.equal(s.savedBy.length, 60);
  assert.equal(good({ savedBy: 7 }).savedBy, '');
  assert.equal(summaryFrom({ drawings: 1 }), null);
  for (const bad of HOSTILE) assert.equal(summaryFrom(bad), null);
});

test('parseSummary: round-trips for its own project; another project’s, missing, broken, nameless and newer are not ok', () => {
  const s = good();
  const r = parseSummary(JSON.stringify(s), 'p-1');
  assert.equal(r.ok, true); assert.deepEqual(r.summary, s);
  assert.equal(parseSummary(JSON.stringify(s), 'p-2').reason, 'other-project');
  assert.equal(parseSummary(null, 'p-1').reason, 'missing');
  assert.equal(parseSummary(undefined, 'p-1').reason, 'missing');
  assert.equal(parseSummary('{', 'p-1').reason, 'unreadable');
  assert.equal(parseSummary('[]', 'p-1').reason, 'invalid');
  assert.equal(parseSummary('{}', 'p-1').reason, 'invalid');
  assert.equal(parseSummary(JSON.stringify(Object.assign({}, s, { format: 2 })), 'p-1').reason, 'newer');
});

test('portfolioRows: ordered by name ignoring case; a project with no usable summary says it needs opening', () => {
  const projects = [{ folder: 'beta', id: 'p-2', name: 'beta', root: false }, { folder: 'Alpha', id: 'p-1', name: 'Alpha', root: false }, { folder: 'c', id: 'p-3', name: 'Cee', root: false }];
  const summaries = new Map([['p-1', parseSummary(JSON.stringify(good()), 'p-1')], ['p-2', { ok: false, reason: 'missing' }]]);
  const rows = portfolioRows(projects, summaries);
  assert.deepEqual(rows.map(r => r.name), ['Alpha', 'beta', 'Cee']);
  assert.equal(rows[0].needsOpen, false); assert.equal(rows[0].summary.tags, 340);
  assert.equal(rows[1].needsOpen, true); assert.equal(rows[1].summary, null);
  assert.equal(rows[2].needsOpen, true);
  const asObject = portfolioRows(projects, { 'p-1': parseSummary(JSON.stringify(good()), 'p-1') });
  assert.equal(asObject[0].needsOpen, false);
  for (const bad of HOSTILE) assert.deepEqual(portfolioRows(bad, summaries), []);
  assert.doesNotThrow(() => portfolioRows(projects, null));
});

// ── Slice 2: helpers the page uses ───────────────────────────────────────────
const P = (id, name) => ({ folder: name, id, name, root: false });

test('chooseProject: the last one used if it is there; the only one; otherwise ask; none when there are none', () => {
  const two = [P('p-1', 'A'), P('p-2', 'B')];
  assert.deepEqual(chooseProject(two, 'p-2'), { open: two[1], why: 'last' });
  assert.deepEqual(chooseProject([two[0]], 'p-9'), { open: two[0], why: 'only' });
  assert.deepEqual(chooseProject([two[0]], undefined), { open: two[0], why: 'only' });
  assert.deepEqual(chooseProject(two, 'p-9'), { open: null, why: 'pick' });
  assert.deepEqual(chooseProject(two, null), { open: null, why: 'pick' });
  assert.deepEqual(chooseProject([], 'p-1'), { open: null, why: 'none' });
  for (const bad of HOSTILE) assert.deepEqual(chooseProject(bad, 'p-1'), { open: null, why: 'none' });
});

test('lastProjectKey: by workspace id, or by folder name when there is no workspace file yet', () => {
  assert.equal(lastProjectKey('w-1', 'Hub'), 'pidLastProject:w-1');
  assert.equal(lastProjectKey(null, 'Hub'), 'pidLastProject:folder:Hub');
  assert.equal(lastProjectKey(undefined, undefined), 'pidLastProject:folder:');
});

test('memoryOwner and needsReset: memory that belongs to no folder yet is kept; memory of another project is wiped', () => {
  assert.equal(memoryOwner('p-1'), 'p:p-1');
  assert.equal(memoryOwner(null), 'legacy');
  assert.equal(memoryOwner(7), 'legacy');
  assert.equal(needsReset(null, 'p:p-1'), false);
  assert.equal(needsReset(undefined, 'legacy'), false);
  assert.equal(needsReset('p:p-1', 'p:p-1'), false);
  assert.equal(needsReset('p:p-1', 'p:p-2'), true);
  assert.equal(needsReset('legacy', 'p:p-1'), true);
  assert.equal(needsReset('p:p-1', 'legacy'), true);
  assert.equal(needsReset('legacy', 'legacy'), false);                 // the same plain register, or not known to differ
  assert.equal(needsReset('legacy', 'legacy', true), false);           // the same folder again: merged, as always
  assert.equal(needsReset('legacy', 'legacy', false), true);           // a different plain register folder: wiped, never merged
  assert.equal(needsReset('p:p-1', 'p:p-1', false), false);            // the folder check only decides between plain registers
  assert.equal(needsReset(null, 'legacy', false), false);              // memory that belongs to no folder yet is still kept
});

test('stampRegister: puts the project id on a copy; with no project the same state comes back', () => {
  const s = { version: 1, tags: [] };
  const r = stampRegister(s, 'p-1');
  assert.equal(r.projectId, 'p-1'); assert.equal(r.version, 1); assert.equal(s.projectId, undefined); assert.notEqual(r, s);
  assert.equal(stampRegister(s, null), s);
  assert.equal(stampRegister(s, ''), s);
  assert.equal(stampRegister(null, 'p-1'), null);
});

test('needsStamp: only when a project is open and the register on disk does not carry its id', () => {
  assert.equal(needsStamp('p-1', undefined), true);
  assert.equal(needsStamp('p-1', ''), true);
  assert.equal(needsStamp('p-1', 'p-1'), false);
  assert.equal(needsStamp('p-1', 'p-2'), false);   // a different id is refused elsewhere, never overwritten here
  assert.equal(needsStamp(null, undefined), false);
});

// ── Slice 3: starting a project from another ─────────────────────────────────
test('freshFamilies: copies of the families with new ids, the same names, patterns and clash setting, stamped now', () => {
  let n = 0;
  const src = [
    { id: 'f1', name: 'Std', patterns: ['SP50-SP60', 'XX'], checkClashes: false, updatedAt: 'old' },
    { id: 'f2', name: ' Proj ', patterns: ['P-'], checkClashes: true },
  ];
  const r = freshFamilies(src, () => 'new' + (++n), 'NOW');
  assert.deepEqual(r, [
    { id: 'new1', name: 'Std', patterns: ['SP50-SP60', 'XX'], checkClashes: false, updatedAt: 'NOW' },
    { id: 'new2', name: 'Proj', patterns: ['P-'], checkClashes: true, updatedAt: 'NOW' },
  ]);
  assert.equal(src[0].id, 'f1'); assert.equal(src[1].name, ' Proj ');   // the source is not changed
  r[0].patterns.push('Z'); assert.deepEqual(src[0].patterns, ['SP50-SP60', 'XX']);   // and the copy shares nothing with it
});

test('freshFamilies: nameless, non-object and badly shaped entries are dropped; the clash setting is only true when it is true', () => {
  const r = freshFamilies([null, 7, { name: '' }, { id: 'x' }, { name: 'A', patterns: 'x', checkClashes: 'yes' }, { name: 'B', patterns: [1, 'ok', null] }], () => 'i', 'NOW');
  assert.deepEqual(r.map(f => f.name), ['A', 'B']);
  assert.deepEqual(r[0].patterns, []); assert.equal(r[0].checkClashes, false);
  assert.deepEqual(r[1].patterns, ['ok']);
  for (const bad of HOSTILE) assert.deepEqual(freshFamilies(bad, () => 'i', 'NOW'), []);
});

test('freshFamilies: every copy gets its own id even if the id source repeats', () => {
  const r = freshFamilies([{ name: 'A' }, { name: 'B' }, { name: 'C' }], () => 'same', 'NOW');
  assert.equal(new Set(r.map(f => f.id)).size, 3);
});

test('starterRegister: an empty register carrying the project id and the families, nothing else', () => {
  const fam = [{ id: 'f1', name: 'A', patterns: [], checkClashes: false, updatedAt: 'NOW' }];
  assert.deepEqual(starterRegister({ projectId: 'p-1', families: fam, now: 'NOW' }),
    { version: 1, savedAt: 'NOW', projectId: 'p-1', drawings: {}, tags: [], revHistory: {}, deletions: {}, famDeletions: {}, families: fam });
  assert.deepEqual(starterRegister({ projectId: 'p-1', now: 'NOW' }).families, []);
  assert.equal(starterRegister({ families: fam, now: 'NOW' }), null);   // no project id, no register
  for (const bad of HOSTILE) assert.equal(starterRegister(bad), null);
});

test('COPY_LIBRARY and isSafeEntryName: only the library and standards are copied, never backups, and never a name that leaves the folder', () => {
  assert.deepEqual(COPY_LIBRARY.files, ['symbol-library.json', 'standard-pack.json']);
  assert.deepEqual(COPY_LIBRARY.dirs, ['standards', 'libraries']);
  assert.equal(COPY_LIBRARY.dirs.includes('backups'), false); assert.equal(COPY_LIBRARY.dirs.includes('archive'), false);
  assert.equal(isSafeEntryName('index.json'), true);
  assert.equal(isSafeEntryName('0123456789ab.json'), true);
  const BS = String.fromCharCode(92);
  for (const bad of ['', '.', '..', 'a/b', 'a' + BS + 'b', '..' + BS + 'x', 'c:evil', null, undefined, 7, {}]) assert.equal(isSafeEntryName(bad), false, String(bad));
});

// ── Deleting a project ───────────────────────────────────────────────────────
const D = (folder, id, root) => ({ folder, id, name: folder || 'Top', root: !!root });
test('canDeleteProject: another project may be deleted; the open one never; the top folder only has its marker removed', () => {
  assert.deepEqual(canDeleteProject(D('Beta', 'p-b'), 'p-a'), { ok: true, mode: 'folder' });
  assert.deepEqual(canDeleteProject(D('Alpha', 'p-a'), 'p-a'), { ok: false, reason: 'open' });
  assert.deepEqual(canDeleteProject(D('', 'p-r', true), 'p-a'), { ok: true, mode: 'marker' });
  assert.deepEqual(canDeleteProject(D('', 'p-r', true), 'p-r'), { ok: false, reason: 'open' });
});

test('canDeleteProject: a folder name that could reach outside the workspace, or a project with no folder name, is refused', () => {
  const BS = String.fromCharCode(92);
  for (const folder of ['..', '.', 'a/b', 'a' + BS + 'b', 'c:x']) assert.deepEqual(canDeleteProject(D(folder, 'p-b'), 'p-a'), { ok: false, reason: 'unsafe' }, folder);
  assert.deepEqual(canDeleteProject({ folder: 'Beta', id: '', name: 'x', root: false }, 'p-a'), { ok: false, reason: 'unknown' });
  for (const bad of HOSTILE) assert.equal(canDeleteProject(bad, 'p-a').ok, false);
  assert.equal(canDeleteProject(D('Beta', 'p-b'), null).ok, true);   // nothing open (not connected to a project): still just not the open one
});

test('confirmMatches: the name typed back, ignoring case and surrounding spaces; empty never matches', () => {
  assert.equal(confirmMatches('  beta site ', 'Beta Site'), true);
  assert.equal(confirmMatches('Beta Site', 'Beta Site'), true);
  assert.equal(confirmMatches('Beta', 'Beta Site'), false);
  assert.equal(confirmMatches('', ''), false);
  assert.equal(confirmMatches('   ', '   '), false);
  for (const bad of HOSTILE) assert.equal(confirmMatches(bad, 'Beta'), false);
  assert.equal(confirmMatches('Beta', null), false);
});

test('adoptedId: the project id a register already carries, so adopting it again keeps its id; none when it has no usable one', () => {
  assert.equal(adoptedId('{"version":1,"projectId":"p-0123456789abcdef","tags":[]}'), 'p-0123456789abcdef');
  assert.equal(adoptedId('{"version":1}'), null);
  assert.equal(adoptedId('{"projectId":""}'), null);
  assert.equal(adoptedId('{"projectId":7}'), null);
  assert.equal(adoptedId('{'), null);
  for (const bad of HOSTILE) assert.equal(adoptedId(bad), null);
});

// ── Slice 4: the summary's symbol check, and how the start screen words things ──
test('summaryFrom and parseSummary carry when the symbol check was last run; an older summary without it reads as never', () => {
  const s = summaryFrom({ projectId: 'p-1', checkedAt: '2026-11-28T10:00:00.000Z', sheetsChecked: 9, sheetsTotal: 12, redShapes: 4 });
  assert.equal(s.checkedAt, '2026-11-28T10:00:00.000Z');
  assert.equal(summaryFrom({ projectId: 'p-1', checkedAt: 7 }).checkedAt, '');
  const old = JSON.stringify({ format: 1, projectId: 'p-1', savedAt: 'x', drawings: 2 });
  assert.equal(parseSummary(old, 'p-1').summary.checkedAt, '');
  assert.deepEqual(parseSummary(JSON.stringify(s), 'p-1').summary, s);
});

test('formatWhen: day, month name, year and the time, in the time zone asked for; nothing for what is not a date', () => {
  assert.equal(formatWhen('2026-11-28T14:05:00.000Z', 'UTC'), '28 Nov 2026, 14:05');
  assert.equal(formatWhen('2026-03-01T09:07:00.000Z', 'UTC'), '1 Mar 2026, 09:07');
  assert.equal(formatWhen('2026-06-01T23:30:00.000Z', 'Europe/London'), '2 Jun 2026, 00:30');
  for (const bad of ['', 'nope', null, undefined, 7, {}]) assert.equal(formatWhen(bad, 'UTC'), '');
});

test('savedLine: when it was saved and by whom; just the date when no name; nothing when never saved', () => {
  assert.equal(savedLine({ savedAt: '2026-11-28T14:05:00.000Z', savedBy: 'Sam' }, 'UTC'), '28 Nov 2026, 14:05 · Sam');
  assert.equal(savedLine({ savedAt: '2026-11-28T14:05:00.000Z', savedBy: '' }, 'UTC'), '28 Nov 2026, 14:05');
  assert.equal(savedLine({ savedAt: '', savedBy: 'Sam' }, 'UTC'), '');
  for (const bad of HOSTILE) assert.equal(savedLine(bad, 'UTC'), '');
});

test('checkLine: sheets checked of the project, the red shapes, and the day; nothing when never run', () => {
  const at = '2026-11-28T10:00:00.000Z';
  assert.equal(checkLine({ checkedAt: at, sheetsChecked: 9, sheetsTotal: 12, redShapes: 4 }, 'UTC'), '9 of 12 sheets · 4 red shapes · 28 Nov 2026');
  assert.equal(checkLine({ checkedAt: at, sheetsChecked: 1, sheetsTotal: 1, redShapes: 1 }, 'UTC'), '1 of 1 sheet · 1 red shape · 28 Nov 2026');
  assert.equal(checkLine({ checkedAt: at, sheetsChecked: 9, sheetsTotal: 12, redShapes: 0 }, 'UTC'), '9 of 12 sheets · no red shapes · 28 Nov 2026');
  assert.equal(checkLine({ checkedAt: '', sheetsChecked: 9, sheetsTotal: 12, redShapes: 4 }, 'UTC'), '');
  for (const bad of HOSTILE) assert.equal(checkLine(bad, 'UTC'), '');
});

test('reportTotals: the sheets checked and the red shapes found, from a finished report; zero for anything unusable', () => {
  assert.deepEqual(reportTotals({ run: { checked: 3 }, sheets: [{ redRows: [1, 2] }, { redRows: [] }, {}, null, { redRows: [7] }] }), { sheetsChecked: 3, redShapes: 3 });
  assert.deepEqual(reportTotals({ run: {}, sheets: [] }), { sheetsChecked: 0, redShapes: 0 });
  for (const bad of HOSTILE) assert.deepEqual(reportTotals(bad), { sheetsChecked: 0, redShapes: 0 });
});
