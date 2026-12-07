import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITE_ORIGIN, isSafeSlug, describeExcerpt, renderEssayPage, publishablePosts, renderSitemap, renderFeed, renderLlms, renderEssayList, STATIC_PAGES } from '../scripts/journal-render.mjs';

const post = (over = {}) => ({
  id: 1, slug: 'the-test-essay', dateISO: '2026-01-10T09:00:00',
  title: 'The Test Essay', excerpt: 'A short excerpt about testing.',
  cover: 'https://img.example/cover.jpg', html: '<p>Body <strong>text</strong>.</p>', ...over,
});
const jsonLd = html => JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)[1]);

test('SITE_ORIGIN is the one place the address lives', () => {
  assert.equal(SITE_ORIGIN, 'https://harveydeason.github.io');
});

test('isSafeSlug accepts lowercase words and digits joined by dashes only', () => {
  for (const ok of ['weekly-waffle-19', 'a', 'a1-b2']) assert.equal(isSafeSlug(ok), true, ok);
  for (const bad of ['', 'A', 'a/b', '..', 'a b', 'é', null, undefined, 5, 'a.b', 'a_b']) assert.equal(isSafeSlug(bad), false, String(bad));
});

test('describeExcerpt keeps short text, cuts long text at a word, collapses whitespace', () => {
  assert.equal(describeExcerpt('Short one.'), 'Short one.');
  assert.equal(describeExcerpt('  a   b \n c '), 'a b c');
  const long = ('word '.repeat(60)).trim();
  const d = describeExcerpt(long);
  assert.ok(d.length <= 155 && d.length > 100, String(d.length));
  assert.ok(!d.endsWith(' '));
  assert.ok(long.startsWith(d));
  assert.equal(describeExcerpt(''), '');
});

test('renderEssayPage has title, canonical, preview tags, feed link and one h1', () => {
  const h = renderEssayPage(post());
  assert.ok(h.includes('<title>The Test Essay — Harvey Deason</title>'));
  assert.ok(h.includes('<link rel="canonical" href="https://harveydeason.github.io/writing/the-test-essay/">'));
  assert.ok(h.includes('property="og:title" content="The Test Essay"'));
  assert.ok(h.includes('property="og:description" content="A short excerpt about testing."'));
  assert.ok(h.includes('property="og:type" content="article"'));
  assert.ok(h.includes('property="og:url" content="https://harveydeason.github.io/writing/the-test-essay/"'));
  assert.ok(h.includes('property="og:image" content="https://img.example/cover.jpg"'));
  assert.ok(h.includes('name="twitter:card"'));
  assert.ok(h.includes('<link rel="alternate" type="application/rss+xml" href="/feed.xml">'));
  assert.equal((h.match(/<h1[ >]/g) || []).length, 1);
  assert.ok(h.includes('<meta name="description" content="A short excerpt about testing.">'));
});

test('renderEssayPage puts the sanitised body inside .post-body with the date shown', () => {
  const h = renderEssayPage(post({ html: '<p>Hello</p><script>alert(1)</script>' }));
  assert.ok(/<div class="post-body"><p>Hello<\/p>[^]*<\/div>/.test(h));
  assert.ok(!h.includes('<script>alert(1)'));
  assert.ok(h.includes('10 January 2026'));
});

test('renderEssayPage JSON-LD parses as a BlogPosting naming Harvey as author', () => {
  const j = jsonLd(renderEssayPage(post()));
  assert.equal(j['@type'], 'BlogPosting');
  assert.equal(j.headline, 'The Test Essay');
  assert.equal(j.datePublished, '2026-01-10T09:00:00');
  assert.equal(j.author.name, 'Harvey Deason');
  assert.equal(j.mainEntityOfPage['@id'], 'https://harveydeason.github.io/writing/the-test-essay/');
});

test('a hostile title or excerpt cannot break out of attributes, text or the JSON-LD block', () => {
  const evil = 'A "q" & <b>x</b> </script><script>alert(1)</script> \']]>';
  const h = renderEssayPage(post({ title: evil, excerpt: evil }));
  assert.equal((h.match(/<script type="application\/ld\+json">/g) || []).length, 1);
  assert.ok(!h.includes('</script><script>alert'));
  assert.ok(!/<title>[^<]*<[^/]/.test(h));
  assert.ok(!h.includes('content="A "q"'));
  const j = jsonLd(h);
  assert.equal(j.headline, evil);
});

test('missing or unsafe cover falls back to the portrait; empty excerpt still gets a description', () => {
  for (const cover of [null, undefined, 'javascript:alert(1)', '//evil/x.jpg', 'https://a b/x.jpg']) {
    assert.ok(renderEssayPage(post({ cover })).includes('property="og:image" content="https://harveydeason.github.io/assets/img/portrait.jpg"'), String(cover));
  }
  const d = /name="description" content="([^"]*)"/.exec(renderEssayPage(post({ excerpt: '' })))[1];
  assert.ok(d.length > 10);
});

test('an unparseable date does not print "Invalid Date" and does not throw', () => {
  const h = renderEssayPage(post({ dateISO: 'not a date' }));
  assert.ok(!h.includes('Invalid'));
});

// —— publishable set, sitemap, feed, llms.txt, essay list, robots ——
const many = n => Array.from({ length: n }, (_, i) => post({
  id: i, slug: 'essay-' + i, title: 'Essay ' + i, excerpt: 'Excerpt ' + i,
  dateISO: `2026-${String((i % 12) + 1).padStart(2, '0')}-${String((i % 27) + 1).padStart(2, '0')}T08:00:00`,
}));

test('publishablePosts keeps safe, unique, non-empty-body posts and nothing else', () => {
  const list = [post({ slug: 'a' }), post({ slug: 'a', title: 'dup' }), post({ slug: 'Bad Slug' }), post({ slug: 'empty', html: '' }), post({ slug: 'b' }), null, 'x'];
  const out = publishablePosts(list);
  assert.deepEqual(out.map(p => p.slug), ['a', 'b']);
  assert.equal(out[0].title, 'The Test Essay');        // first occurrence wins
  assert.deepEqual(publishablePosts(null), []);
});

test('renderSitemap lists every static page and every publishable essay once, absolute, with lastmod', () => {
  const x = renderSitemap([...many(3), post({ slug: 'Bad Slug' }), post({ slug: 'essay-1' })]);
  assert.ok(x.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  const locs = [...x.matchAll(/<loc>([^<]*)<\/loc>/g)].map(m => m[1]);
  assert.equal(locs.length, STATIC_PAGES.length + 3);
  assert.equal(new Set(locs).size, locs.length);
  for (const l of locs) assert.ok(l.startsWith(SITE_ORIGIN + '/'), l);
  assert.ok(locs.includes(SITE_ORIGIN + '/writing/essay-2/'));
  assert.ok(!x.includes('Bad'));
  assert.ok(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/.test(x));
});

test('renderFeed is RSS 2.0 with at most 20 newest-first items, absolute links and CDATA bodies', () => {
  const posts = many(30).map((p, i) => ({ ...p, dateISO: `2026-01-${String(i + 1).padStart(2, '0')}T08:00:00` }));
  const x = renderFeed(posts);
  assert.ok(x.includes('<rss version="2.0"') && x.includes('xmlns:content="http://purl.org/rss/1.0/modules/content/"'));
  const items = x.split('<item>').slice(1);
  assert.equal(items.length, 20);
  assert.ok(items[0].includes('<link>https://harveydeason.github.io/writing/essay-29/</link>'));
  assert.ok(items[19].includes('essay-10/'));
  assert.ok(items.every(i => i.includes('<content:encoded><![CDATA[') && i.includes('<guid isPermaLink="true">')));
  assert.ok(x.includes('rel="self"'));
});

test('renderFeed escapes titles and keeps a CDATA terminator in a body from ending the section', () => {
  const x = renderFeed([post({ title: 'A & B <c> "d"', html: '<p>x ]]> y</p>' })]);
  assert.ok(x.includes('<title>A &amp; B &lt;c&gt; &quot;d&quot;</title>'));
  const cdata = /<content:encoded><!\[CDATA\[([\s\S]*?)\]\]><\/content:encoded>/.exec(x)[1];
  assert.ok(!cdata.includes(']]>'));
});

test('renderFeed is deterministic (no clock) and handles an empty list', () => {
  assert.equal(renderFeed(many(3)), renderFeed(many(3)));
  assert.ok(renderFeed([]).includes('<channel>'));
});

test('renderLlms starts with the site name and links About and every essay', () => {
  const t = renderLlms(many(3));
  assert.ok(t.startsWith('# Harvey Deason'));
  assert.ok(t.includes(SITE_ORIGIN + '/about/'));
  for (const i of [0, 1, 2]) assert.ok(t.includes(`${SITE_ORIGIN}/writing/essay-${i}/`));
});

test('renderEssayList counts publishable essays, links them relatively, newest first, escaped', () => {
  const posts = [post({ slug: 'old', title: 'Old', dateISO: '2025-01-01T00:00:00' }), post({ slug: 'new', title: 'New <b>', dateISO: '2026-06-01T00:00:00' }), post({ slug: 'Bad Slug' })];
  const h = renderEssayList(posts);
  assert.ok(h.includes('<summary>All essays (2)</summary>'));
  assert.ok(h.indexOf('/writing/new/') < h.indexOf('/writing/old/'));
  assert.ok(h.includes('href="/writing/new/"'));
  assert.ok(h.includes('New &lt;b&gt;') && !h.includes('<b>'));
  assert.ok(!h.includes('Bad'));
});

test('robots.txt allows everything and points at the sitemap, with no Disallow', () => {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../robots.txt');
  const t = fs.readFileSync(file, 'utf8');
  assert.ok(/^User-agent: \*$/m.test(t));
  assert.ok(/^Allow: \/$/m.test(t));
  assert.ok(t.includes('Sitemap: https://harveydeason.github.io/sitemap.xml'));
  assert.ok(!/Disallow/i.test(t));
});
