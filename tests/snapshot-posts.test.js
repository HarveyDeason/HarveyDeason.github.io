import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSnapshot, refuseReason } from '../scripts/snapshot-posts.mjs';

const wp = (n, from = 0) => Array.from({ length: n }, (_, i) => ({
  id: from + i, slug: 'p' + (from + i), date: '2026-01-01T00:00:00',
  title: { rendered: 'Title ' + (from + i) }, excerpt: { rendered: '<p>Ex</p>' },
  content: { rendered: '<p>Body ' + (from + i) + '</p>' }, _embedded: {},
}));
const res = (arr, pages) => ({ ok: true, headers: { get: k => (k === 'X-WP-TotalPages' ? String(pages) : null) }, json: async () => arr });

test('buildSnapshot follows every page and keeps the article body', async () => {
  const urls = [];
  const fetchFn = async u => { urls.push(u); return u.includes('page=2') ? res(wp(5, 100), 2) : res(wp(100), 2); };
  const posts = await buildSnapshot(fetchFn);
  assert.equal(posts.length, 105);
  assert.equal(urls.length, 2);
  assert.ok(posts[0].html.includes('Body 0'));
  assert.equal(posts[0].title, 'Title 0');
});

test('buildSnapshot fails rather than saving half the archive when a later page fails', async () => {
  const fetchFn = async u => (u.includes('page=2') ? { ok: false, status: 500 } : res(wp(100), 2));
  await assert.rejects(buildSnapshot(fetchFn), /page 2/);
});

test('buildSnapshot throws on an HTTP error for the first page', async () => {
  await assert.rejects(buildSnapshot(async () => ({ ok: false, status: 503 })), /503/);
});

test('refuseReason: refuses empty, refuses shrinking, allows growth, --force allows shrinking', () => {
  assert.match(refuseReason([], 5), /no posts/);
  assert.match(refuseReason(null, 5), /no posts/);
  assert.match(refuseReason(new Array(3).fill({}), 5), /shrink/);
  assert.equal(refuseReason(new Array(6).fill({}), 5), null);
  assert.equal(refuseReason(new Array(5).fill({}), 5), null);
  assert.equal(refuseReason(new Array(3).fill({}), 5, true), null);
});

test('data/posts.json is a usable fallback: non-empty list of posts with slug, title, date and body', () => {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data/posts.json');
  const posts = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(Array.isArray(posts) && posts.length > 0);
  const slugs = new Set();
  for (const p of posts) {
    assert.ok(typeof p.slug === 'string' && p.slug, 'slug');
    assert.ok(typeof p.title === 'string' && p.title, 'title');
    assert.ok(typeof p.dateISO === 'string' && !Number.isNaN(Date.parse(p.dateISO)), 'date');
    assert.ok(typeof p.html === 'string', 'html body');
    assert.ok(!slugs.has(p.slug), 'duplicate slug ' + p.slug);
    slugs.add(p.slug);
  }
});
