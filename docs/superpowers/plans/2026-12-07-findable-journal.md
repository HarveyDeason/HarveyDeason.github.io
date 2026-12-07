# Findable journal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give each journal essay a real static page, plus sitemap, RSS feed, robots, `llms.txt` and link-preview tags, all generated from `data/posts.json`.

**Architecture:** Pure render functions in `scripts/journal-render.mjs` (plus a no-DOM allowlist sanitiser in `scripts/html-allowlist.mjs`) turn posts into files; `scripts/build-journal.mjs` writes them and a test re-renders in memory to prove the committed files are current. Existing pages gain head tags; shelf, palette and cards link to the new pages; a root `404.html` sends not-yet-generated essay URLs to the old JS page.

**Tech Stack:** Node ESM, `node --test`, vanilla HTML. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-07-findable-journal-design.md`

## Global Constraints

- Site address in ONE constant: `SITE_ORIGIN = 'https://harveydeason.github.io'` (exported from `scripts/journal-render.mjs`).
- No new npm dependencies, no server-side build step: generated files are committed.
- Essay slugs must match `^[a-z0-9-]+$`; others are skipped (no page, not in sitemap/list/feed) and counted in script output.
- Allowlist for essay HTML tags: `P BR STRONG EM B I U A H2 H3 H4 BLOCKQUOTE UL OL LI IMG FIGURE FIGCAPTION PRE CODE HR`; attributes `A: href,title`, `IMG: src,alt`. Link URLs: `http(s):`, `mailto:`, `#`, or root-relative (`/` but not `//`). Image URLs: `http(s):` or root-relative. `A` gets `rel="noopener"`; `IMG` gets `loading="lazy"`.
- Description = first 155 characters of the excerpt, cut at a word. Preview image everywhere = `${SITE_ORIGIN}/assets/img/portrait.jpg`.
- Feed: RSS 2.0, newest 20 essays, full sanitised HTML in `content:encoded` CDATA.
- Old links `/writing/post.html?slug=...` keep working; `post.html` is `noindex`.
- `robots.txt` allows everything and has a `Sitemap:` line; it never blocks `post.html`.
- Test files are invented data only; one repo invariant test checks generated files are current.

## Review Focus

- Title/excerpt containing `<`, `&`, `"`, `'` or `]]>` must be escaped in HTML attributes, JSON-LD, sitemap/feed XML (owner: Tasks 2, 3).
- A title or excerpt containing `</script>` must not break out of the JSON-LD block (owner: Task 2).
- A post with empty `html`, empty excerpt, `cover: null` or an unsafe cover URL still yields a valid page, or is skipped cleanly if `html` is empty (owner: Task 2, 5).
- A new essay on WordPress with no generated page yet: its `/writing/<slug>/` link must not dead-end (owner: Task 6, `404.html`).
- An essay removed from the snapshot: its generated directory is deleted, and the up-to-date test fails if not (owner: Task 5).

---

### Task 1: No-DOM allowlist sanitiser

**Files:**
- Create: `scripts/html-allowlist.mjs`
- Test: `tests/html-allowlist.test.js`

**Interfaces:**
- Produces: `sanitizeEssayHtml(html: string): string` and `escText(s: string): string`, `escAttr(s: string): string` (escape `& < > " '`).

- [ ] **Step 1: Write the failing tests.** In `tests/html-allowlist.test.js` assert: `<p>Hi <strong>x</strong></p>` passes through unchanged; `<script>alert(1)</script>` becomes inert text (output contains no `<script`); `<img src=x onerror=alert(1)` (unterminated) outputs `&lt;img src=x onerror=alert(1)` with no `<img`; `<a href="javascript:alert(1)">t</a>` keeps the text but has no `href` and no `javascript:`; `<p onclick="x()">` drops `onclick`; `<div><p>a</p></div>` drops `<div>` but keeps `<p>a</p>`; `<!-- c -->` removed; `<![CDATA[x]]>` not emitted as markup; `<img src="//evil/x.png">` has no `src`; `<a href="/about/">` kept with `rel="noopener"`; `<img src="https://i.example/a.jpg" alt="a">` kept with `loading="lazy"`; attribute value `title='a"b'` re-escaped to `title="a&quot;b"`; a loop over 20 hostile strings never throws and never yields `<script`, `onerror=`, `onclick=` or `javascript:` inside a tag.
- [ ] **Step 2: Run** `node --test tests/html-allowlist.test.js` and confirm FAIL (module missing).
- [ ] **Step 3: Implement `sanitizeEssayHtml`** as a tokenizer: scan for `<`; if it begins a complete, well-formed open/close tag (name, optional attributes, closing `>`) handle it, otherwise emit `<` as `&lt;` text; allowlisted tags re-emit with only allowlisted, URL-checked, re-escaped attributes; non-allowlisted tags are dropped (their text content stays, escaped); comments and `<!...>` dropped. Text between tags passes through unchanged when it is already valid entity text, else escaped (decide with a single rule: escape bare `<`, `>`, and `&` not starting a valid entity).
- [ ] **Step 4: Run tests, expect PASS.**
- [ ] **Step 5: Commit** `git add scripts/html-allowlist.mjs tests/html-allowlist.test.js && git commit -m "feat(journal): no-DOM allowlist sanitiser for generated essay pages"`

### Task 2: Essay page renderer

**Files:**
- Create: `scripts/journal-render.mjs`
- Test: `tests/journal-render.test.js`

**Interfaces:**
- Consumes: `sanitizeEssayHtml`, `escText`, `escAttr` from Task 1.
- Produces: `SITE_ORIGIN: string`; `isSafeSlug(slug: unknown): boolean`; `describeExcerpt(text: string, max = 155): string`; `renderEssayPage(post: Post, origin = SITE_ORIGIN): string` where `Post = { slug, title, excerpt, dateISO, cover, html }`.

- [ ] **Step 1: Failing tests.** `isSafeSlug`: true for `weekly-waffle-19`, false for `''`, `A`, `a/b`, `..`, `a b`, `é`, `null`. `describeExcerpt`: short text unchanged; long text cut at a word, length <= 155, no trailing space; collapses whitespace. `renderEssayPage` on an invented post: contains `<title>` with the escaped title and ` — Harvey Deason`; `<link rel="canonical" href="https://harveydeason.github.io/writing/<slug>/">`; `og:title`, `og:description`, `og:type` = `article`, `og:url`, `og:image` (cover when it is an `https:` URL, else the portrait); `twitter:card`; `<link rel="alternate" type="application/rss+xml" href="/feed.xml">`; exactly one `<h1>`; the sanitised body inside `.post-body`; a `<script type="application/ld+json">` whose text parses with `JSON.parse` into `@type: BlogPosting` with `headline`, `datePublished`, `author.name = "Harvey Deason"`, `mainEntityOfPage`; a title of `A "q" & <b>x</b> </script><script>alert(1)` produces escaped attributes, no second `<script>`, and still parseable JSON-LD (`<` written as `\u003c`); `cover: null` and `cover: 'javascript:x'` fall back to the portrait; empty `excerpt` gives a non-empty fallback description.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement the three functions and `renderEssayPage`.** The page mirrors `writing/post.html`'s head and chrome (same inline dark-mode script, `/assets/css/site.css`, icon, goatcounter tag) and its markup: `<main class="reading">`, back link to `/writing/`, then `<article class="post-article">` with `<p class="post-meta mono">` (date as `D Month YYYY`, en-GB), `<h1 class="post-title">`, `<div class="post-body">`. Its module script calls `mountLayout('writing')`, `initPalette()`, `initMotion()` as `post.html` does. JSON-LD is `JSON.stringify` with `<` replaced by `\u003c`.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `git add scripts/journal-render.mjs tests/journal-render.test.js && git commit -m "feat(journal): static essay page renderer"`

### Task 3: Sitemap, feed, llms.txt, essay list, robots

**Files:**
- Modify: `scripts/journal-render.mjs`
- Create: `robots.txt`
- Test: `tests/journal-render.test.js`

**Interfaces:**
- Consumes: Task 2 exports.
- Produces: `renderSitemap(posts: Post[], origin = SITE_ORIGIN): string`; `renderFeed(posts: Post[], origin = SITE_ORIGIN): string` (newest 20); `renderLlms(posts: Post[], origin = SITE_ORIGIN): string`; `renderEssayList(posts: Post[]): string` (an HTML fragment: `<details class="essay-index"><summary>All essays (N)</summary><ul>…</ul></details>`, newest first, links `/writing/<slug>/`, titles escaped); `STATIC_PAGES: string[]` = `['/', '/about/', '/tools/', '/writing/', '/contact/']`.

- [ ] **Step 1: Failing tests.** Sitemap: XML declaration, one `<url><loc>` per static page and per safe-slug post, all absolute, no duplicates, `<lastmod>` as `YYYY-MM-DD` on essays, a title with `&` never appears raw, unsafe slugs absent. Feed: `<rss version="2.0"` with `xmlns:content`; at most 20 `<item>`; newest first; `<link>` absolute; `content:encoded` in CDATA; a body containing `]]>` is split so the XML stays well-formed (check by asserting the output contains no `]]>` before the final closing of each CDATA, i.e. split into `]]]]><![CDATA[>`); titles XML-escaped. Llms: starts with `# Harvey Deason`, lists the About page URL and each essay URL. Essay list: count in summary equals number of safe-slug posts; hostile title escaped. `robots.txt` (read from disk): contains `User-agent: *`, `Allow: /`, `Sitemap: https://harveydeason.github.io/sitemap.xml`, and no `Disallow` line.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement the four renderers and write `robots.txt`.** Posts are assumed newest-first as stored; sort by `dateISO` descending anyway for the feed and list.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `git add scripts/journal-render.mjs robots.txt tests/journal-render.test.js && git commit -m "feat(journal): sitemap, feed, llms.txt, essay list, robots"`

### Task 4: Head tags and essay-list slot on existing pages

**Files:**
- Modify: `index.html`, `tools/index.html`, `contact/index.html`, `about/index.html` (add feed link only), `writing/index.html`, `writing/post.html`
- Test: `tests/site-head.test.js` (create)

**Interfaces:**
- Produces: marker comments `<!-- essay-index:start -->` and `<!-- essay-index:end -->` in `writing/index.html` (consumed by Task 5).

- [ ] **Step 1: Failing tests** reading each file from disk: home, tools, contact, writing each have `<meta name="description"` (non-empty, <= 170 chars), `rel="canonical"` with the matching absolute URL, `og:title`, `og:description`, `og:image` (the portrait URL), `og:url`, `twitter:card`; all five of home, tools, contact, writing, about have `<link rel="alternate" type="application/rss+xml" href="/feed.xml">`; `writing/index.html` contains both markers exactly once and start precedes end; `writing/post.html` has `<meta name="robots" content="noindex">`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Add the tags** following `about/index.html`'s existing pattern. Descriptions are drafts for Harvey's review in the PR: home "Harvey Deason, senior design engineer in the UK water industry. Hand-built engineering instruments and a journal on work, output and the well-considered life."; tools "Single-purpose engineering instruments for drawing offices and water-industry design: naming, hydraulics, P&ID tags, steelwork, schedules."; contact "Get in touch with Harvey Deason."; writing "The Journal: essays on doing considered work in an inconsiderate industry, by Harvey Deason." Replace the `<noscript>` message in `writing/index.html` with the markers (empty between them for now) inside `<noscript>`-free markup placed under the shelf; keep a one-line JS-off note inside the markers' parent.
- [ ] **Step 4: Run, expect PASS; run `node --test tests/layout.test.js` to confirm no layout regression.**
- [ ] **Step 5: Commit** `git add index.html tools/index.html contact/index.html about/index.html writing/index.html writing/post.html tests/site-head.test.js && git commit -m "feat(site): descriptions, canonical, preview and feed tags on every page"`

### Task 5: Generator and committed output

**Files:**
- Create: `scripts/build-journal.mjs`, `tests/journal-build.test.js`
- Generated and committed: `writing/<slug>/index.html` (per safe post), `sitemap.xml`, `feed.xml`, `llms.txt`, updated `writing/index.html`

**Interfaces:**
- Consumes: all renderers (Tasks 2-3), `data/posts.json`.
- Produces: `buildAll(posts: Post[], writingIndexHtml: string, origin = SITE_ORIGIN): { files: Map<string, string>, skipped: string[] }` (keys are repo-relative paths, e.g. `writing/foo/index.html`, `sitemap.xml`); CLI `node scripts/build-journal.mjs` writes only changed files, deletes `writing/<dir>/` directories whose slug is no longer a post (only directories containing a generated `index.html` and matching the slug pattern; never touches `post.html` or `index.html`), and prints counts of written, unchanged, deleted, skipped.

- [ ] **Step 1: Failing tests.** `buildAll` on invented posts: returns a page per safe post with non-empty `html`; skips (and lists in `skipped`) unsafe slugs, empty-`html` posts and duplicate slugs (first wins); replaces only the region between the markers in a given `writing/index.html` string and leaves the rest byte-identical; running `buildAll` twice gives identical output (idempotent). **Up-to-date invariant:** read the real `data/posts.json` and `writing/index.html`, run `buildAll`, and assert every returned file exists on disk with identical content, and that every directory under `writing/` that holds a generated essay page corresponds to a returned file (no stale pages).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement `buildAll` and the CLI** (guard direct execution as `scripts/snapshot-posts.mjs` does). Write files via temp-file-then-rename.
- [ ] **Step 4: Run the CLI once (`node scripts/build-journal.mjs`), then `node --test tests/journal-build.test.js` expecting PASS.** Open two generated pages and `sitemap.xml` and check they look right.
- [ ] **Step 5: Commit** `git add scripts/build-journal.mjs tests/journal-build.test.js writing sitemap.xml feed.xml llms.txt && git commit -m "feat(journal): generate essay pages, sitemap, feed and llms.txt from the snapshot"`

### Task 6: Links, redirect, and 404 fallback

**Files:**
- Modify: `assets/js/shelf.js` (line ~96), `assets/js/palette.js` (line ~51), `assets/js/wordpress.js` (`renderPostCard`, line ~86), `writing/post.html`
- Create: `404.html`
- Test: `tests/shelf.test.js`, `tests/wordpress.test.js`, `tests/site-head.test.js` (update/extend)

**Interfaces:**
- Produces: `essayHref(slug: string): string` exported from `assets/js/wordpress.js`, returning `/writing/<slug>/` when the slug matches `^[a-z0-9-]+$` else `/writing/post.html?slug=<encoded>`.

- [ ] **Step 1: Failing tests.** `essayHref('weekly-waffle-19') === '/writing/weekly-waffle-19/'`; `essayHref('a b')` and an accented slug fall back to the `post.html?slug=` form with encoding; update the two existing assertions (`tests/shelf.test.js:157`, `tests/wordpress.test.js:37`) to the new URLs; palette `postItem` href uses `essayHref` (export `postItem` if not exported, or assert through the palette's existing test surface). `404.html` (read from disk): has `noindex`, contains a script that maps a path matching `^/writing/([a-z0-9-]+)/?$` to `/writing/post.html?slug=$1`, and a visible "Page not found" message with links to `/` and `/writing/` for any other path. `writing/post.html`: its script contains a redirect to `essayHref`-style URL guarded by "the slug exists in `/data/posts.json`" (assert on the source text for `location.replace` and `/data/posts.json`).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** `essayHref` in `wordpress.js` and use it in the three link sites; in `post.html` after reading the slug, fetch `/data/posts.json`, and if a post with that slug exists and `essayHref(slug)` is not the `post.html` form, `location.replace` to it (never when the fetch fails: continue rendering as today); create `404.html` using the site chrome and CSS like other pages.
- [ ] **Step 4: Run the full suite `node --test`; expect only the two known escaping-audit failures.**
- [ ] **Step 5: Commit** `git add assets/js 404.html writing/post.html tests && git commit -m "feat(journal): link to essay pages; old links and not-yet-generated essays still resolve"`

### Task 7: Verify and open the PR

**Files:** none new.

- [ ] **Step 1: Serve the worktree** with the scratchpad server (`node <scratchpad>/serve.mjs D:\ClaudeCode\harveydeason-site-journal 5051`) and, in the browser pane: open `/writing/<some-slug>/` and compare against the old `post.html` view (same look, dark and light, phone width); open `/writing/` and confirm the shelf, the collapsed "All essays (N)" list and its links; click a book and a palette result and confirm they land on `/writing/<slug>/`; open `/writing/post.html?slug=<slug>` and confirm it redirects; open `/writing/not-a-real-essay/` on a server that honours `404.html` (the scratchpad server needs a 404 fallback to `404.html`; add that) and confirm the friendly page.
- [ ] **Step 2: No-JavaScript check:** `curl`/`Invoke-WebRequest` the raw HTML of one generated page and of `/writing/` and confirm the essay text and the essay list are present without running scripts; fetch `sitemap.xml`, `feed.xml`, `robots.txt`, `llms.txt` and confirm each is served with sensible content.
- [ ] **Step 3: Run the full suite and record pass/fail counts.**
- [ ] **Step 4: Push the branch and open a PR** with the counts, the draft page descriptions for Harvey's review, and the note that after publishing an essay Harvey runs `node scripts/snapshot-posts.mjs` then `node scripts/build-journal.mjs` and commits. Do not merge without Harvey's say-so.
