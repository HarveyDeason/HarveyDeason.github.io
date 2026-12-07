import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { essayHref, redirectTarget } from '../assets/js/wordpress.js';
import { postItem } from '../assets/js/palette.js';
import { isSafeSlug } from '../scripts/journal-render.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('essayHref points at the essay page for safe slugs and at the JS reader otherwise', () => {
  assert.equal(essayHref('weekly-waffle-19'), '/writing/weekly-waffle-19/');
  assert.equal(essayHref('a b'), '/writing/post.html?slug=a%20b');
  assert.equal(essayHref('exercise-vo%e2%82%82-max'), '/writing/post.html?slug=exercise-vo%25e2%2582%2582-max');
  assert.equal(essayHref(''), '/writing/post.html?slug=');
});

test('browser essayHref and the generator agree on what a safe slug is', () => {
  for (const s of ['ok-1', 'a', 'A', 'a/b', '..', 'a b', 'é', 'a.b', 'a_b', '', 'x%20y']) {
    assert.equal(essayHref(s).startsWith('/writing/post.html'), !isSafeSlug(s), JSON.stringify(s));
  }
});

test('the palette links posts through essayHref', () => {
  assert.equal(postItem({ slug: 'cold-exposure', title: 'Cold', excerpt: 'x' }).href, '/writing/cold-exposure/');
  assert.equal(postItem({ slug: 'a b', title: 'T' }).href, '/writing/post.html?slug=a%20b');
});

test('redirectTarget redirects only when the stored copy has a publishable page for that slug', () => {
  const list = [{ slug: 'a', html: '<p>x</p>' }, { slug: 'empty', html: '' }, { slug: 'b c', html: '<p>x</p>' }, null];
  assert.equal(redirectTarget('a', list), '/writing/a/');
  assert.equal(redirectTarget('empty', list), null);
  assert.equal(redirectTarget('b c', list), null);
  assert.equal(redirectTarget('nope', list), null);
  assert.equal(redirectTarget('a', null), null);
  assert.equal(redirectTarget(null, list), null);
});

test('post.html redirects to the essay page when one exists, and honours r=0 so a missing page cannot loop', () => {
  const h = read('writing/post.html');
  assert.ok(h.includes('redirectTarget'));
  assert.ok(h.includes('/data/posts.json'));
  assert.ok(h.includes('location.replace'));
  assert.ok(/get\('r'\)\s*!==\s*'0'/.test(h));
});

test('404.html is noindex, sends an essay-shaped path to the JS reader with r=0, and shows a not-found message otherwise', () => {
  const h = read('404.html');
  assert.ok(h.includes('<meta name="robots" content="noindex">'));
  assert.ok(h.includes('location.replace'));
  assert.ok(h.includes('/writing/post.html?slug='));
  assert.ok(h.includes('&r=0'));
  assert.ok(/\[a-z0-9-\]\+/.test(h));
  assert.ok(/Page not found/i.test(h));
  assert.ok(h.includes('href="/"') && h.includes('href="/writing/"'));
});
