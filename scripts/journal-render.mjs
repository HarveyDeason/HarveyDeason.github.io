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

// ——— the rest of the generated files ———————————————————————————————

export const STATIC_PAGES = ['/', '/about/', '/tools/', '/writing/', '/contact/'];

// The posts that get pages, and so the only ones listed anywhere: a safe slug,
// first occurrence wins, and a non-empty body. Everything else is skipped.
export function publishablePosts(posts){
  if(!Array.isArray(posts)) return [];
  const seen = new Set();
  const out = [];
  for(const p of posts){
    if(!p || typeof p !== 'object' || !isSafeSlug(p.slug) || seen.has(p.slug)) continue;
    if(typeof p.html !== 'string' || !p.html.trim()) continue;
    seen.add(p.slug);
    out.push(p);
  }
  return out;
}

const byNewest = (a, b) => (String(b.dateISO || '') > String(a.dateISO || '') ? 1 : String(b.dateISO || '') < String(a.dateISO || '') ? -1 : 0);
const essayUrl = (p, origin) => `${origin}/writing/${p.slug}/`;

export function renderSitemap(posts, origin = SITE_ORIGIN){
  const urls = STATIC_PAGES.map(pg => `  <url><loc>${escText(origin + pg)}</loc></url>`);
  for(const p of publishablePosts(posts).sort(byNewest)){
    const last = dateOnly(p.dateISO);
    urls.push(`  <url><loc>${escText(essayUrl(p, origin))}</loc>${last ? `<lastmod>${last}</lastmod>` : ''}</url>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

// RFC 822 date from the WordPress date (no timezone), read as UTC so the output
// never depends on the machine that generates it.
function rfc822(iso){
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2}))?/.exec(String(iso || ''));
  if(!m) return '';
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0))).toUTCString();
}
const cdata = s => '<![CDATA[' + String(s).split(']]>').join(']]]]><![CDATA[>') + ']]>';

export function renderFeed(posts, origin = SITE_ORIGIN){
  const items = publishablePosts(posts).sort(byNewest).slice(0, 20).map(p => {
    const url = essayUrl(p, origin);
    const pub = rfc822(p.dateISO);
    return `    <item>
      <title>${escText(p.title)}</title>
      <link>${escText(url)}</link>
      <guid isPermaLink="true">${escText(url)}</guid>${pub ? `\n      <pubDate>${pub}</pubDate>` : ''}
      <description>${escText(describeExcerpt(p.excerpt))}</description>
      <content:encoded>${cdata(sanitizeEssayHtml(p.html))}</content:encoded>
    </item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>The Journal — Harvey Deason</title>
    <link>${escText(origin)}/writing/</link>
    <description>Essays on doing considered work in an inconsiderate industry.</description>
    <language>en-gb</language>
    <atom:link href="${escText(origin)}/feed.xml" rel="self" type="application/rss+xml"/>
${items.join('\n')}
  </channel>
</rss>
`;
}

export function renderLlms(posts, origin = SITE_ORIGIN){
  const lines = [
    '# Harvey Deason',
    '',
    '> Senior design engineer in the UK water industry. Builds browser-based engineering instruments and writes a journal on work, output and the well-considered life.',
    '',
    '## About',
    `- [About Harvey Deason](${origin}/about/): career, qualifications and what he builds`,
    `- [The instruments](${origin}/tools/): single-purpose engineering tools for drawing offices and water-industry design`,
    '',
    '## Essays',
  ];
  for(const p of publishablePosts(posts).sort(byNewest)){
    const d = describeExcerpt(p.excerpt, 120);
    lines.push(`- [${String(p.title).replace(/[\[\]]/g, '')}](${essayUrl(p, origin)})${d ? ': ' + d : ''}`);
  }
  return lines.join('\n') + '\n';
}

// Collapsed plain-link list for /writing/, so the essays are in the HTML without JavaScript.
export function renderEssayList(posts){
  const list = publishablePosts(posts).sort(byNewest);
  const items = list.map(p => `      <li><a href="/writing/${escAttr(p.slug)}/">${escText(p.title)}</a></li>`).join('\n');
  return `<details class="essay-index">
    <summary>All essays (${list.length})</summary>
    <ul>
${items}
    </ul>
  </details>`;
}
