import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAll, writeBuild } from '../scripts/build-journal.mjs';
import { GENERATED_MARK } from '../scripts/journal-render.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const post = (slug, over = {}) => ({ id: 1, slug, dateISO: '2026-01-10T09:00:00', title: 'T ' + slug, excerpt: 'E', cover: null, html: '<p>Body ' + slug + '</p>', ...over });
const INDEX = '<html>\n  <body>\n    <div>\n        <!-- essay-index:start -->\n        old stuff\n        <!-- essay-index:end -->\n    </div>\n  </body>\n</html>\n';
const lf = s => s.replace(/\r\n/g, '\n');

test('buildAll returns a page per publishable post plus sitemap, feed, llms and the writing index', () => {
  const { files, skipped } = buildAll([post('a'), post('b')], INDEX);
  assert.deepEqual([...files.keys()].sort(), ['feed.xml', 'llms.txt', 'sitemap.xml', 'writing/a/index.html', 'writing/b/index.html', 'writing/index.html']);
  assert.deepEqual(skipped, []);
  assert.ok(files.get('writing/a/index.html').includes(GENERATED_MARK));
});

test('buildAll skips unsafe slugs, empty bodies and duplicates, and says why', () => {
  const { files, skipped } = buildAll([post('ok'), post('Bad Slug'), post('empty', { html: '' }), post('ok', { title: 'dup' })], INDEX);
  assert.deepEqual([...files.keys()].filter(k => k.startsWith('writing/') && k !== 'writing/index.html'), ['writing/ok/index.html']);
  assert.equal(skipped.length, 3);
  assert.ok(skipped.some(s => /unsafe slug/.test(s)) && skipped.some(s => /empty/.test(s)) && skipped.some(s => /duplicate/.test(s)));
});

test('buildAll replaces only the region between the markers and keeps indentation', () => {
  const out = buildAll([post('a')], INDEX).files.get('writing/index.html');
  assert.ok(out.startsWith('<html>\n  <body>\n    <div>\n        <!-- essay-index:start -->\n'));
  assert.ok(out.endsWith('        <!-- essay-index:end -->\n    </div>\n  </body>\n</html>\n'));
  assert.ok(out.includes('<summary>All essays (1)</summary>'));
  assert.ok(!out.includes('old stuff'));
});

test('buildAll is idempotent and throws a clear error when the markers are missing', () => {
  const posts = [post('a'), post('b')];
  const first = buildAll(posts, INDEX).files;
  const second = buildAll(posts, first.get('writing/index.html')).files;
  for (const [k, v] of first) assert.equal(second.get(k), v, k);
  assert.throws(() => buildAll(posts, '<html></html>'), /essay-index/);
});

test('buildAll copes with a non-array and with junk entries', () => {
  assert.doesNotThrow(() => buildAll(null, INDEX));
  assert.doesNotThrow(() => buildAll([null, 5, {}, post('a')], INDEX));
});

function tmpSite(){
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'jb-'));
  fs.mkdirSync(path.join(d, 'writing'));
  fs.writeFileSync(path.join(d, 'writing', 'post.html'), 'POST');
  fs.writeFileSync(path.join(d, 'writing', 'index.html'), INDEX);
  return d;
}

test('writeBuild writes new files, reports unchanged on a second run, and never touches post.html', () => {
  const d = tmpSite();
  const { files } = buildAll([post('a')], INDEX);
  const r1 = writeBuild(d, files);
  assert.ok(r1.written >= 4 && r1.deleted === 0);
  assert.ok(fs.existsSync(path.join(d, 'writing', 'a', 'index.html')));
  assert.equal(fs.readFileSync(path.join(d, 'writing', 'post.html'), 'utf8'), 'POST');
  const r2 = writeBuild(d, files);
  assert.equal(r2.written, 0);
  assert.equal(r2.unchanged, files.size);
});

test('writeBuild deletes the page of an essay that is gone, but only generated pages', () => {
  const d = tmpSite();
  writeBuild(d, buildAll([post('keep'), post('gone')], INDEX).files);
  fs.mkdirSync(path.join(d, 'writing', 'hand-made'));
  fs.writeFileSync(path.join(d, 'writing', 'hand-made', 'index.html'), '<p>mine</p>');
  fs.mkdirSync(path.join(d, 'writing', 'notes'));
  const r = writeBuild(d, buildAll([post('keep')], fs.readFileSync(path.join(d, 'writing', 'index.html'), 'utf8')).files);
  assert.equal(r.deleted, 1);
  assert.ok(!fs.existsSync(path.join(d, 'writing', 'gone')));
  assert.ok(fs.existsSync(path.join(d, 'writing', 'keep', 'index.html')));
  assert.ok(fs.existsSync(path.join(d, 'writing', 'hand-made', 'index.html')), 'hand-made page must survive');
  assert.ok(fs.existsSync(path.join(d, 'writing', 'notes')));
});

test('the committed generated files are up to date with data/posts.json (run: node scripts/build-journal.mjs)', () => {
  const posts = JSON.parse(fs.readFileSync(path.join(root, 'data', 'posts.json'), 'utf8'));
  const idx = fs.readFileSync(path.join(root, 'writing', 'index.html'), 'utf8');
  const { files } = buildAll(posts, idx);
  for (const [rel, want] of files) {
    const f = path.join(root, rel);
    assert.ok(fs.existsSync(f), `${rel} is missing: run node scripts/build-journal.mjs`);
    assert.equal(lf(fs.readFileSync(f, 'utf8')), lf(want), `${rel} is out of date: run node scripts/build-journal.mjs`);
  }
  for (const name of fs.readdirSync(path.join(root, 'writing'), { withFileTypes: true })) {
    if (!name.isDirectory()) continue;
    const idxFile = path.join(root, 'writing', name.name, 'index.html');
    if (fs.existsSync(idxFile) && fs.readFileSync(idxFile, 'utf8').includes(GENERATED_MARK)) {
      assert.ok(files.has(`writing/${name.name}/index.html`), `stale generated page writing/${name.name}/`);
    }
  }
});
