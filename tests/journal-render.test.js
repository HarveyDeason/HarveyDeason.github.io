import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SITE_ORIGIN, isSafeSlug, describeExcerpt, renderEssayPage } from '../scripts/journal-render.mjs';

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
