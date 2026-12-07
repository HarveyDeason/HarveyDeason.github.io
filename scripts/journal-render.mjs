// Pure renderers for the generated journal: essay pages (and, below, the
// sitemap, feed, llms.txt and essay list). No file or network access here;
// scripts/build-journal.mjs does the writing.
import { sanitizeEssayHtml, escText, escAttr } from './html-allowlist.mjs';

// The one place the site address lives. A custom domain later is one edit here.
export const SITE_ORIGIN = 'https://harveydeason.github.io';
const PORTRAIT = '/assets/img/portrait.jpg';
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];

export function isSafeSlug(slug){
  return typeof slug === 'string' && /^[a-z0-9-]+$/.test(slug);
}

// First `max` characters of the excerpt, cut at a word, whitespace collapsed.
export function describeExcerpt(text, max = 155){
  const t = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  if(t.length <= max) return t;
  const cut = t.slice(0, max + 1);
  const at = cut.lastIndexOf(' ');
  return (at > 0 ? cut.slice(0, at) : t.slice(0, max)).trim();
}

function dateParts(iso){
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if(!m) return null;
  const mon = Number(m[2]);
  if(mon < 1 || mon > 12) return null;
  return { y: m[1], m: mon, d: Number(m[3]), ymd: `${m[1]}-${m[2]}-${m[3]}` };
}
export function dateOnly(iso){ const p = dateParts(iso); return p ? p.ymd : ''; }
function longDate(iso){ const p = dateParts(iso); return p ? `${p.d} ${MONTHS[p.m - 1]} ${p.y}` : ''; }

function absImage(cover, origin){
  const c = typeof cover === 'string' ? cover.trim() : '';
  return /^https?:\/\/[^\s"'<>]+$/i.test(c) ? c : origin + PORTRAIT;
}

// JSON for a <script type="application/ld+json"> block: every `<` is written as
// the six characters backslash-u-0-0-3-c, so a title containing a closing script
// tag cannot end the block. Built from char codes so no escape sequence has to
// survive editing; the line and paragraph separators are escaped the same way.
const BACKSLASH = String.fromCharCode(92);
const LS = new RegExp(String.fromCharCode(0x2028), 'g');
const PS = new RegExp(String.fromCharCode(0x2029), 'g');
function ldJson(obj){
  return JSON.stringify(obj)
    .replace(/</g, BACKSLASH + 'u003c')
    .replace(LS, BACKSLASH + 'u2028')
    .replace(PS, BACKSLASH + 'u2029');
}

const MODE_SCRIPT = `(function(){try{var s=localStorage.getItem('hd-mode');var d=s==='dark'||s==='light'?s:(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.dataset.mode=d;}catch(e){}})();`;

export function renderEssayPage(post, origin = SITE_ORIGIN){
  const url = `${origin}/writing/${post.slug}/`;
  const title = String(post.title || '');
  const desc = describeExcerpt(post.excerpt) || 'An essay by Harvey Deason in The Journal.';
  const image = absImage(post.cover, origin);
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: title,
    description: desc,
    datePublished: post.dateISO || undefined,
    author: { '@type': 'Person', name: 'Harvey Deason', url: `${origin}/about/` },
    image,
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
  };
  const date = longDate(post.dateISO);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escText(title)} — Harvey Deason</title>
  <meta name="description" content="${escAttr(desc)}">
  <link rel="canonical" href="${escAttr(url)}">
  <meta property="og:title" content="${escAttr(title)}">
  <meta property="og:description" content="${escAttr(desc)}">
  <meta property="og:type" content="article">
  <meta property="og:url" content="${escAttr(url)}">
  <meta property="og:image" content="${escAttr(image)}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="alternate" type="application/rss+xml" href="/feed.xml">
  <script type="application/ld+json">${ldJson(ld)}</script>
  <script>${MODE_SCRIPT}</script>
  <link rel="stylesheet" href="/assets/css/site.css">
  <link rel="icon" href="/assets/img/seal.svg">
  <script data-goatcounter="https://harveydeason.goatcounter.com/count"
        async src="//gc.zgo.at/count.js"></script>
</head>
<body>
  <header id="site-header"></header>
  <main class="reading">
    <a class="link-btn back" href="/writing/">← The Journal</a>
    <div id="post"><article class="post-article">
    <p class="post-meta mono">${escText(date)}</p>
    <h1 class="post-title">${escText(title)}</h1>
    <div class="post-body">${sanitizeEssayHtml(post.html)}</div>
  </article></div>
  </main>
  <footer id="site-footer"></footer>
  <script type="module">
    import { mountLayout } from '/assets/js/layout.js';
    import { initMotion } from '/assets/js/motion.js';
    import { initPalette } from '/assets/js/palette.js';

    mountLayout('writing');
    initPalette();
    initMotion();
  </script>
</body>
</html>
`;
}
