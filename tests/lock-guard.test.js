// The lock refuses a page that has lost a fix already shipped (tools-src is per-worktree and gitignored, so a stale copy is easy to lock by mistake).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missingMarkers, scriptSyntaxErrors } from '../scripts/lock-tools.mjs';

const RULES = { 'widget.html': ['fastLookup(', 'cacheFix = true'], 'other.html': ['x'] };

test('a page holding every marker passes', () => {
  assert.deepEqual(missingMarkers('widget.html', 'a fastLookup(b) c cacheFix = true', RULES), []);
});

test('a page missing a marker is refused, and the missing ones are named', () => {
  assert.deepEqual(missingMarkers('widget.html', 'only fastLookup( here', RULES), ['cacheFix = true']);
  assert.deepEqual(missingMarkers('widget.html', '', RULES), ['fastLookup(', 'cacheFix = true']);
});

test('a tool with no rules passes; bad rules or text never throw', () => {
  assert.deepEqual(missingMarkers('unlisted.html', 'anything', RULES), []);
  for (const bad of [null, undefined, 7, [], { 'widget.html': 'x' }, { 'widget.html': [3, null] }]) assert.doesNotThrow(() => missingMarkers('widget.html', 'text', bad));
  assert.doesNotThrow(() => missingMarkers('widget.html', null, RULES));
  assert.deepEqual(missingMarkers('widget.html', null, RULES), ['fastLookup(', 'cacheFix = true']);
});

// A syntax error in the page's own script breaks every button on it, and the lock would encrypt it and ship it. It is refused instead.
const page = body => '<html><body><script>' + body + '</script></body></html>';
test('scriptSyntaxErrors: a page whose scripts compile has none', () => {
  assert.deepEqual(scriptSyntaxErrors(page("function a() { return 'fine'; } a();")), []);
});
test('scriptSyntaxErrors: an apostrophe inside a single-quoted string is found, and named', () => {
  const r = scriptSyntaxErrors(page("const t = 'the project's id';"));
  assert.equal(r.length, 1);
  assert.match(r[0], /SyntaxError/);
});
test('scriptSyntaxErrors: scripts with a src, module scripts and data blocks are not compiled', () => {
  const html = '<script src="x.js"></script><script type="module">import x from "./x.js"; export const a = 1;</script><script type="application/json">{ not js }</script>' + page('const ok = 1;');
  assert.deepEqual(scriptSyntaxErrors(html), []);
});
test('scriptSyntaxErrors: one error per broken script; bad input never throws', () => {
  assert.equal(scriptSyntaxErrors(page('let a = ;') + page('let b = 1;') + page('let = 3 3;')).length, 2);
  for (const bad of [null, undefined, 7, {}, []]) assert.deepEqual(scriptSyntaxErrors(bad), []);
});
