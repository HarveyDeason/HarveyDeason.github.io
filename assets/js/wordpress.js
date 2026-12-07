const SITE = 'harveydeason.wordpress.com';
const BASE = `https://public-api.wordpress.com/wp/v2/sites/${SITE}/posts`;

// Named entities only — numeric forms are handled generically by decode().
const ENTITIES = {
  '&amp;':'&',
  '&lt;':'<',
  '&gt;':'>',
  '&quot;':'"',
  '&apos;':"'",
  '&ndash;':'–',
  '&mdash;':'—',
  '&lsquo;':'‘',
  '&rsquo;':'’',
  '&ldquo;':'“',
  '&rdquo;':'”',
  '&hellip;':'…',
  '&nbsp;':' '
};

// Decodes named entities via the table above and any numeric entity (decimal
// or hex) generically, so characters outside the table — emoji especially —
// survive instead of arriving as literal junk. No DOM, so this runs in node.
function decode(s){
  return String(s||'').replace(/&(#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z]+);/g, (m, body) => {
    if(body[0] === '#'){
      const cp = (body[1] === 'x' || body[1] === 'X')
        ? parseInt(body.slice(2), 16)
        : parseInt(body.slice(1), 10);
      if(!Number.isFinite(cp) || cp < 1 || cp > 0x10FFFF) return m;
      return String.fromCodePoint(cp);
    }
    return ENTITIES[m] ?? m;
  });
}
// Tags become a space (not empty) so text on either side of a block boundary
// (`</p><p>`, `<br>`, headings) doesn't get concatenated into one run-on word.
// Runs of whitespace — including U+00A0, which decode() can produce from a
// numeric &#160;/&#xA0; entity — then collapse to a single space.
function stripTags(s){
  return decode(String(s||''))
    .replace(/<[^>]*>/g, ' ')
    .replace(/[ \t\n\r ]+/g, ' ')
    .trim();
}

// WordPress bakes a "Continue reading &lsquo;Post Title&rsquo;" read-more link
// into excerpt.rendered. Once tags are stripped that sentence fragment is left
// dangling at the end of the excerpt, duplicating the title shown just above
// it in the blurb panel. Only strip it when it's a genuine trailing WP tail —
// "Continue reading" immediately followed by a quoted title running to the
// end of the string (straight or curly quotes, optional trailing ellipsis/
// arrow) — so prose that merely contains the words "continue reading"
// mid-sentence is left alone.
const CONTINUE_READING_RE = /\s*Continue reading\s*[“"][^”"]*[”"]\s*[…→]*\s*$/i;
function stripContinueReading(s){
  return String(s || '').replace(CONTINUE_READING_RE, '').trim();
}

// Escapes plain-text values for safe interpolation into an HTML string.
// Escape & first so entities introduced by the later replacements aren't
// double-escaped. Exported because assets/js/shelf.js escapes with it too —
// keep it in one place, it is what keeps WordPress text out of innerHTML.
export function esc(s){
  return String(s == null ? '' : s)
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

export function normalizePost(o){
  const media = o._embedded && o._embedded['wp:featuredmedia'];
  return {
    id: o.id,
    slug: o.slug,
    dateISO: o.date,
    title: stripTags(o.title?.rendered ?? ''),
    excerpt: stripContinueReading(stripTags(o.excerpt?.rendered ?? '')),
    cover: (media && media[0] && media[0].source_url) || null,
    html: o.content?.rendered ?? '',
  };
}

function fmtDate(iso){ try { return new Date(iso).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'2-digit'}); } catch { return ''; } }

// Where an essay lives. Safe slugs have a generated static page; anything else
// (a slug with an encoded character, say) falls back to the JS reader page.
// The same rule as isSafeSlug in scripts/journal-render.mjs; tests/essay-links.test.js keeps them equal.
export function essayHref(slug){
  return typeof slug === 'string' && /^[a-z0-9-]+$/.test(slug)
    ? `/writing/${slug}/`
    : `/writing/post.html?slug=${encodeURIComponent(slug)}`;
}

// For the old reader page: the static page to go to, or null when the stored copy
// has no publishable page for this slug (same rule the generator uses).
export function redirectTarget(slug, list){
  if(typeof slug !== 'string' || !/^[a-z0-9-]+$/.test(slug) || !Array.isArray(list)) return null;
  const hit = list.find(p => p && p.slug === slug && typeof p.html === 'string' && p.html.trim());
  return hit ? essayHref(slug) : null;
}

export function renderPostCard(p){
  return `<a class="post" href="${esc(essayHref(p.slug))}">
    <span class="date mono">${fmtDate(p.dateISO)}</span>
    <span class="t"><h3>${esc(p.title)}</h3><p>${esc(p.excerpt)}</p></span>
    <span class="a">→</span>
  </a>`;
}

// skeleton placeholders shown while the journal feed loads
export function renderSkeletonRows(n = 3){
  let out = '';
  for(let i = 0; i < n; i++){
    out += `<div class="post" aria-hidden="true">
      <span class="date skeleton" style="height:12px"></span>
      <span class="t">
        <span class="skeleton" style="display:block;height:16px;width:44%"></span>
        <span class="skeleton" style="display:block;height:13px;width:72%;margin-top:7px"></span>
      </span>
    </div>`;
  }
  return out;
}

const CACHE_TTL = 10 * 60 * 1000;
// `stale: true` ignores the age: used only when WordPress cannot be reached,
// so a visitor who has been here before still sees the last list they had.
function cacheGet(k, { stale = false } = {}){ try{const r=JSON.parse(localStorage.getItem(k)); if(r&&(stale||Date.now()-r.t<CACHE_TTL)) return r.v;}catch{} return null; }
function cacheSet(k,v){ try{localStorage.setItem(k,JSON.stringify({t:Date.now(),v}));}catch{} }

// The shelf, the home page and the command palette only show title, excerpt,
// date, slug and cover. Asking for every article's full text (and every embedded
// author/term) was ~850 KB and took 5-12 s, which on a slow connection ran out
// of patience and showed "momentarily unavailable". This asks for ~100 KB.
// The single-post page still fetches the full article (fetchPostBySlug).
const LIST_QUERY = '_embed=wp:featuredmedia&_fields=id,slug,date,title,excerpt,_links,_embedded';

// One request with a timeout and one retry. A hanging or briefly failing
// WordPress call is common enough that giving up on the first attempt was the
// most likely way for the journal to disappear.
async function getWithRetry(fetchFn, url, { timeoutMs = 8000, retryDelayMs = 800, attempts = 2 } = {}){
  let lastErr;
  for(let i = 0; i < attempts; i++){
    if(i > 0 && retryDelayMs) await new Promise(r => setTimeout(r, retryDelayMs));
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
    try{
      const res = await fetchFn(url, ctl ? { signal: ctl.signal } : undefined);
      if(!res.ok){ lastErr = new Error('WordPress API error '+res.status); continue; }
      return res;
    }catch(e){ lastErr = e; }
    finally{ if(timer) clearTimeout(timer); }
  }
  throw lastErr;
}

// WordPress caps per_page at 100. `all:true` follows X-WP-TotalPages so the
// shelf and the command palette see every post rather than silently stopping
// at the first page — the bookcase makes a truncated archive obvious.
export async function fetchPosts({ perPage = 10, all = false, fetchFn = fetch, timeoutMs, retryDelayMs } = {}){
  const key = `wp:list:${all ? 'all' : perPage}`;
  const hit = cacheGet(key); if(hit) return hit;
  const opts = { timeoutMs, retryDelayMs };

  try{
    const size = all ? 100 : perPage;
    const res = await getWithRetry(fetchFn, `${BASE}?${LIST_QUERY}&per_page=${size}`, opts);
    let posts = (await res.json()).map(normalizePost);

    if(all){
      const pages = Number(res.headers?.get?.('X-WP-TotalPages')) || 1;
      for(let page = 2; page <= pages; page++){
        let more;
        try{ more = await getWithRetry(fetchFn, `${BASE}?${LIST_QUERY}&per_page=${size}&page=${page}`, opts); }
        catch{ break; }                         // keep what we have rather than failing the page
        posts = posts.concat((await more.json()).map(normalizePost));
      }
    }

    cacheSet(key, posts); return posts;
  }catch(e){
    const old = cacheGet(key, { stale: true });   // last good copy beats an error message
    if(old && old.length) return old;
    // WordPress could not be reached at all (a work firewall or content blocker
    // can do that): fall back to the copy of the posts kept on this site.
    const snap = await snapshotPosts(fetchFn);
    if(snap) return all ? snap : snap.slice(0, perPage);
    throw e;
  }
}

// data/posts.json is written by scripts/snapshot-posts.mjs. It is only a
// fallback: it can be behind WordPress by a few posts, so it is never preferred
// over a live answer. Anything malformed is ignored rather than trusted.
const SNAPSHOT_URL = '/data/posts.json';
async function snapshotPosts(fetchFn){
  try{
    const res = await fetchFn(SNAPSHOT_URL);
    if(!res || !res.ok) return null;
    const arr = await res.json();
    if(!Array.isArray(arr)) return null;
    const posts = arr.filter(p => p && typeof p.slug === 'string' && p.slug && typeof p.title === 'string');
    return posts.length ? posts : null;
  }catch{ return null; }
}

export async function fetchPostBySlug(slug, fetchFn = fetch, opts = {}){
  try{
    const res = await getWithRetry(fetchFn, `${BASE}?_embed&slug=${encodeURIComponent(slug)}`, opts);
    const arr = await res.json();
    return arr.length ? normalizePost(arr[0]) : null;
  }catch(e){
    // Unreachable is not "not found": use the stored copy if it has this post,
    // otherwise report the failure rather than a false "Post not found".
    const snap = await snapshotPosts(fetchFn);
    const hit = snap && snap.find(p => p.slug === slug);
    if(hit) return { ...hit, html: typeof hit.html === 'string' ? hit.html : '' };
    throw e;
  }
}

// allowlist DOM sanitiser (browser)
const ALLOWED = new Set(['P','BR','STRONG','EM','B','I','U','A','H2','H3','H4','BLOCKQUOTE','UL','OL','LI','IMG','FIGURE','FIGCAPTION','PRE','CODE','HR']);
const ATTRS = { A:['href','title'], IMG:['src','alt'] };
function safeUrl(v, kind){
  v = (v||'').trim();
  if(kind==='href') return /^(https?:|mailto:|#)/i.test(v) || (v.startsWith('/') && !v.startsWith('//'));
  return /^https?:/i.test(v) || (v.startsWith('/') && !v.startsWith('//'));
}
// validate a featured-image URL and escape it for safe attribute interpolation; null if unsafe
function safeCover(u){
  return (u && safeUrl(u,'src'))
    ? String(u).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/'/g,'&#39;').replace(/</g,'&lt;')
    : null;
}
export function sanitizeHtml(html){
  const tpl = document.createElement('template'); tpl.innerHTML = html;
  (function clean(node){
    [...node.childNodes].forEach(n=>{
      if(n.nodeType===1){
        const tag=n.tagName;
        clean(n);                                 // clean descendants first
        if(!ALLOWED.has(tag)){ n.replaceWith(...n.childNodes); return; }
        [...n.attributes].forEach(a=>{ if(!(ATTRS[tag]||[]).includes(a.name)) n.removeAttribute(a.name); });
        if(tag==='A'){ if(!safeUrl(n.getAttribute('href'),'href')) n.removeAttribute('href'); n.setAttribute('rel','noopener'); }
        if(tag==='IMG'){ if(!safeUrl(n.getAttribute('src'),'src')) n.removeAttribute('src'); }
      } else if(n.nodeType!==3){ n.remove(); }     // drop comments/others; keep text nodes
    });
  })(tpl.content);
  return tpl.innerHTML;
}

export function mountPosts(elId, posts){
  const el=document.getElementById(elId); if(!el) return;
  el.innerHTML = posts.length ? posts.map(renderPostCard).join('') : '<p class="sub">No posts yet.</p>';
}

export function mountSinglePost(elId, post){
  const el=document.getElementById(elId); if(!el) return;
  if(!post){ el.innerHTML='<p class="sub">Post not found. <a class="link-btn" href="/writing/">Back to the Journal →</a></p>'; return; }
  el.innerHTML = `<article class="post-article">
    <p class="post-meta mono">${new Date(post.dateISO).toLocaleDateString('en-GB',{day:'numeric',month:'long',year:'numeric'})}</p>
    <h1 class="post-title">${esc(post.title)}</h1>
    <div class="post-body">${sanitizeHtml(post.html)}</div>
  </article>`;
}
