// Allowlist HTML sanitiser for essay pages generated in node (no DOM here).
// Safe by construction: it never copies input through. It recognises complete,
// well-formed tags only, and re-emits just the allowlisted tags and attributes,
// with every value re-escaped. Anything it does not recognise as a complete tag
// (an unterminated `<img src=x onerror=` for example) is escaped as plain text.
// Same allowlist and URL rules as the browser sanitiser in assets/js/wordpress.js.

const ALLOWED = new Set(['p','br','strong','em','b','i','u','a','h2','h3','h4','blockquote','ul','ol','li','img','figure','figcaption','pre','code','hr']);
const VOID = new Set(['br','hr','img']);
const ATTRS = { a: ['href', 'title'], img: ['src', 'alt'] };

// Strict escape for values we author ourselves (titles, excerpts, attributes).
export function escText(s){
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
export const escAttr = escText;

// For text and values that arrive already entity-encoded from WordPress
// (`&amp;`, `&#8217;`): keep valid entities, escape everything else.
function escKeepEntities(s){
  return s
    .replace(/&(?!#?[A-Za-z0-9]+;)/g, '&amp;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// A URL is judged on what the browser will see after decoding entities, so a
// value hiding its scheme or its leading slashes behind an entity is refused.
function safeUrl(raw, kind){
  const v = String(raw).trim();
  const plain = v.replace(/&amp;/gi, '&');
  if(/&#|&[A-Za-z]+;/.test(plain)) return null;            // any other entity: refuse
  if(/[\u0000-\u001f\u007f\s]/.test(plain)) return null;   // control chars / spaces inside a URL
  const ok = kind === 'href'
    ? /^(https?:|mailto:|#)/i.test(plain) || (plain.startsWith('/') && !plain.startsWith('//'))
    : /^https?:/i.test(plain) || (plain.startsWith('/') && !plain.startsWith('//'));
  return ok ? v : null;
}

const TAG_RE = /^<(\/?)([A-Za-z][A-Za-z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/;
const ATTR_RE = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function keptAttrs(tag, chunk){
  const allow = ATTRS[tag] || [];
  const out = [];
  const seen = new Set();
  for(const m of chunk.matchAll(ATTR_RE)){
    const name = m[1].toLowerCase();
    if(!allow.includes(name) || seen.has(name)) continue;
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    if(name === 'href' || name === 'src'){
      const ok = safeUrl(val, name === 'href' ? 'href' : 'src');
      if(ok === null) continue;
      seen.add(name); out.push([name, ok]);
    }else{
      seen.add(name); out.push([name, val]);
    }
  }
  return out;
}

export function sanitizeEssayHtml(html){
  if(typeof html !== 'string') return '';
  const s = html.replace(/\u0000/g, '');
  let out = '';
  let i = 0;
  while(i < s.length){
    const lt = s.indexOf('<', i);
    if(lt === -1){ out += escKeepEntities(s.slice(i)); break; }
    out += escKeepEntities(s.slice(i, lt));

    if(s.startsWith('<!--', lt)){
      const end = s.indexOf('-->', lt + 4);
      if(end !== -1){ i = end + 3; continue; }
      out += '&lt;'; i = lt + 1; continue;                 // unterminated comment: text
    }
    if(s[lt + 1] === '!' || s[lt + 1] === '?'){
      const end = s.indexOf('>', lt + 2);
      if(end !== -1){ i = end + 1; continue; }             // declaration / CDATA / PI: dropped
      out += '&lt;'; i = lt + 1; continue;
    }
    const m = TAG_RE.exec(s.slice(lt));
    if(!m){ out += '&lt;'; i = lt + 1; continue; }         // not a complete tag: text
    i = lt + m[0].length;
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    if(!ALLOWED.has(tag)) continue;                         // drop the tag, keep surrounding text
    if(closing){ if(!VOID.has(tag)) out += `</${tag}>`; continue; }
    const attrs = keptAttrs(tag, m[3]);
    if(tag === 'img' && !attrs.some(([n]) => n === 'src')) continue;   // an image with no safe source is nothing
    let open = `<${tag}`;
    for(const [n, v] of attrs) open += ` ${n}="${escKeepEntities(v)}"`;
    if(tag === 'a') open += ' rel="noopener"';
    if(tag === 'img') open += ' loading="lazy"';
    out += open + '>';
  }
  return out;
}
