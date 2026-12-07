import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const ORIGIN = 'https://harveydeason.github.io';
const PORTRAIT = ORIGIN + '/assets/img/portrait.jpg';
const FEED = '<link rel="alternate" type="application/rss+xml" href="/feed.xml">';

const PAGES = [
  ['index.html', '/'],
  ['tools/index.html', '/tools/'],
  ['contact/index.html', '/contact/'],
  ['writing/index.html', '/writing/'],
];
const meta = (h, attr, name) => new RegExp(`<meta ${attr}="${name}" content="([^"]*)"`).exec(h)?.[1];

for (const [file, url] of PAGES) {
  test(`${file} has a description, canonical, preview and Twitter tags`, () => {
    const h = read(file);
    const d = meta(h, 'name', 'description');
    assert.ok(d && d.length > 20 && d.length <= 170, `description length ${d && d.length}`);
    assert.ok(h.includes(`<link rel="canonical" href="${ORIGIN}${url}">`));
    assert.ok(meta(h, 'property', 'og:title'));
    assert.equal(meta(h, 'property', 'og:description'), d);
    assert.equal(meta(h, 'property', 'og:image'), PORTRAIT);
    assert.equal(meta(h, 'property', 'og:url'), ORIGIN + url);
    assert.ok(h.includes('name="twitter:card"'));
  });
}

test('every public page links the RSS feed', () => {
  for (const f of ['index.html', 'tools/index.html', 'contact/index.html', 'writing/index.html', 'about/index.html']) {
    assert.ok(read(f).includes(FEED), f);
  }
});

test('writing/index.html has the essay-list markers exactly once, start before end', () => {
  const h = read('writing/index.html');
  const a = h.indexOf('<!-- essay-index:start -->');
  const b = h.indexOf('<!-- essay-index:end -->');
  assert.ok(a > 0 && b > a);
  assert.equal(h.split('<!-- essay-index:start -->').length, 2);
  assert.equal(h.split('<!-- essay-index:end -->').length, 2);
});

test('the old JS-rendered post page is noindex', () => {
  assert.ok(read('writing/post.html').includes('<meta name="robots" content="noindex">'));
});
