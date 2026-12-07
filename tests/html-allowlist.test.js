import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeEssayHtml, escText, escAttr } from '../scripts/html-allowlist.mjs';

test('escText and escAttr escape & < > " \'', () => {
  assert.equal(escText(`a & <b> "c" 'd'`), 'a &amp; &lt;b&gt; &quot;c&quot; &#39;d&#39;');
  assert.equal(escAttr(`a"b`), 'a&quot;b');
  assert.equal(escText(null), '');
});

test('allowlisted markup passes through unchanged', () => {
  assert.equal(sanitizeEssayHtml('<p>Hi <strong>x</strong></p>'), '<p>Hi <strong>x</strong></p>');
});

test('a script element becomes inert text', () => {
  const out = sanitizeEssayHtml('<script>alert(1)</script><p>ok</p>');
  assert.ok(!out.includes('<script'));
  assert.ok(out.includes('<p>ok</p>'));
});

test('an unterminated tag is text, not markup (the unterminated-img hole class)', () => {
  const out = sanitizeEssayHtml('<img src=x onerror=alert(1)');
  assert.ok(!out.includes('<img'));
  assert.ok(out.includes('&lt;img src=x onerror=alert(1)'));
});

test('javascript: links lose their href but keep their text', () => {
  const out = sanitizeEssayHtml('<a href="javascript:alert(1)">t</a>');
  assert.ok(!out.includes('javascript:'));
  assert.ok(out.includes('>t</a>'));
});

test('event-handler and unknown attributes are dropped', () => {
  const out = sanitizeEssayHtml('<p onclick="x()" class="c" style="y">a</p>');
  assert.equal(out, '<p>a</p>');
});

test('non-allowlisted wrappers are dropped but their text stays', () => {
  assert.equal(sanitizeEssayHtml('<div><p>a</p></div>'), '<p>a</p>');
  assert.equal(sanitizeEssayHtml('<span>x</span>'), 'x');
});

test('comments and declarations never reach the output as markup', () => {
  const out = sanitizeEssayHtml('a<!-- c -->b<![CDATA[x]]>c<!DOCTYPE html>d');
  assert.ok(!out.includes('<!'));
  assert.ok(out.includes('a') && out.includes('b') && out.includes('d'));
});

test('protocol-relative and javascript image sources are removed', () => {
  assert.ok(!/src=/.test(sanitizeEssayHtml('<img src="//evil/x.png">')));
  assert.ok(!/src=/.test(sanitizeEssayHtml('<img src="javascript:x">')));
});

test('safe link and image URLs are kept, with rel and loading added', () => {
  assert.equal(sanitizeEssayHtml('<a href="/about/">x</a>'), '<a href="/about/" rel="noopener">x</a>');
  assert.equal(sanitizeEssayHtml('<img src="https://i.example/a.jpg" alt="a">'), '<img src="https://i.example/a.jpg" alt="a" loading="lazy">');
  assert.ok(sanitizeEssayHtml('<a href="mailto:a@b.c">m</a>').includes('href="mailto:a@b.c"'));
  assert.ok(sanitizeEssayHtml('<a href="#top">m</a>').includes('href="#top"'));
});

test('attribute values are re-escaped', () => {
  const out = sanitizeEssayHtml(`<a href="/x" title='a"b'>t</a>`);
  assert.ok(out.includes('title="a&quot;b"'));
});

test('text with a bare < or & is escaped', () => {
  assert.equal(sanitizeEssayHtml('1 < 2 & 3 > 2'), '1 &lt; 2 &amp; 3 &gt; 2');
  assert.equal(sanitizeEssayHtml('Tom &amp; Jerry &#8217;s'), 'Tom &amp; Jerry &#8217;s');
});

test('hostile inputs never throw and never yield an active script, handler or javascript: URL', () => {
  const hostile = [
    '<script>x</script>', '<SCRIPT SRC=//evil></SCRIPT>', '<img src=x onerror=alert(1)>', '<img/src=x/onerror=alert(1)>',
    '<a href=" javascript:alert(1)">x</a>', '<a href="JaVaScRiPt:alert(1)">x</a>', '<a href="&#106;avascript:alert(1)">x</a>',
    '<svg onload=alert(1)>', '<iframe src="//evil"></iframe>', '<p <script>alert(1)</script>>', '<<script>script>alert(1)<</script>/script>',
    '<a href="x" onmouseover="alert(1)">', '<style>*{}</style>', '<math><mi xlink:href="javascript:alert(1)">', '</p></div></a>',
    '<', '<>', '<a', '<a href="', '<!--', '<![CDATA[', '\u0000<script>', '<img src="x" alt="` onerror=alert(1) `">',
  ];
  for (const h of hostile) {
    let out;
    assert.doesNotThrow(() => { out = sanitizeEssayHtml(h); }, h);
    const tags = out.match(/<[^>]*>/g) || [];
    for (const t of tags) {
      assert.ok(!/^<\s*script/i.test(t), `script tag in ${out} from ${h}`);
      assert.ok(!/\son\w+\s*=/i.test(t), `handler in ${t} from ${h}`);
      assert.ok(!/javascript:/i.test(t), `js url in ${t} from ${h}`);
    }
  }
});

test('non-string input yields an empty string', () => {
  for (const v of [null, undefined, 5, {}, []]) assert.equal(sanitizeEssayHtml(v), '');
});

test('a URL that hides its scheme or leading slashes behind an entity is refused', () => {
  for (const h of ['<a href="/&#47;evil.example">x</a>', '<a href="&#47;/evil.example">x</a>', '<a href="java&#115;cript:alert(1)">x</a>', '<a href="https://ok.example/?a=1&amp;b=2">x</a>']) {
    const out = sanitizeEssayHtml(h);
    if (h.includes('ok.example')) assert.ok(out.includes('href="https://ok.example/?a=1&amp;b=2"'), out);
    else assert.ok(!/href=/.test(out), out);
  }
});
