#!/usr/bin/env node
// CLI: encrypts plaintext tool HTML files from tools-src/ into complete
// loader pages (tools/<slug>.html) plus a vault manifest, gating them
// behind one "workshop code" (passphrase) that is never written to disk.
//
// I/O and prompting only — all crypto lives in vault-lib.mjs.

import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { deriveKey, encryptText, makeManifest } from './vault-lib.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(REPO_ROOT, 'tools-src');
const TOOLS_DIR = path.join(REPO_ROOT, 'tools');
const MANIFEST_PATH = path.join(TOOLS_DIR, 'vault-manifest.json');
const BUILD_PATH = path.join(TOOLS_DIR, 'build.json');
const MUST_HAVE_PATH = path.join(REPO_ROOT, 'scripts', 'tool-must-have.json');

/**
 * Lists the plaintext tool HTML files to lock, sorted for stable output.
 * Throws a clear, actionable error if tools-src/ is missing or empty —
 * it is gitignored and won't exist on a fresh checkout.
 */
export async function listSourceFiles(srcDir) {
  let entries;
  try {
    entries = await fs.readdir(srcDir, { withFileTypes: true });
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new Error(
        `tools-src/ not found at ${srcDir}. Create it and add the plaintext tool HTML files before running lock-tools.`,
      );
    }
    throw err;
  }

  const htmlFiles = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.html'))
    .map((entry) => entry.name)
    .sort();

  if (htmlFiles.length === 0) {
    throw new Error(`tools-src/ is empty (no .html files found) at ${srcDir}.`);
  }

  return htmlFiles;
}

/**
 * Which of a tool's required strings (scripts/tool-must-have.json) the page text lacks. A page that lacks any has lost a fix that
 * already shipped, so the lock refuses it. Never throws: unusable rules or text count as nothing found.
 */
export function missingMarkers(filename, text, rules) {
  try {
    const list = rules && typeof rules === 'object' && Array.isArray(rules[filename]) ? rules[filename].filter((m) => typeof m === 'string' && m) : [];
    const body = typeof text === 'string' ? text : '';
    return list.filter((m) => !body.includes(m));
  } catch {
    return [];
  }
}

/**
 * Syntax errors in a page's own inline scripts, as messages. A syntax error stops the whole script, so every button on the page stops working,
 * and the lock would otherwise encrypt and ship it. Only plain inline scripts are compiled (not ones with a src, modules or data blocks), and
 * nothing is run. Never throws: unusable text counts as nothing found.
 */
export function scriptSyntaxErrors(text) {
  const out = [];
  try {
    const body = typeof text === 'string' ? text : '';
    const re = /<script([^>]*)>([\s\S]*?)<\/script>/gi;
    let m, n = 0;
    while ((m = re.exec(body))) {
      n++;
      const attrs = m[1] || '';
      if (/\bsrc\s*=/i.test(attrs)) continue;
      const type = (attrs.match(/\btype\s*=\s*["']?([^"'\s>]+)/i) || [])[1];
      if (type && !/^(text|application)\/(javascript|ecmascript)$/i.test(type)) continue;
      try { new vm.Script(m[2], { filename: 'inline-script-' + n }); }
      catch (e) { out.push('script ' + n + ': ' + (e && e.name ? e.name : 'Error') + ': ' + (e && e.message ? e.message : String(e))); }
    }
  } catch { /* nothing found */ }
  return out;
}

/** Slug = source filename without its extension, e.g. "hydrosizer.html" -> "hydrosizer". */
export function slugFromFilename(filename) {
  return path.basename(filename, path.extname(filename));
}

/**
 * Build identity.
 *
 * These tools are left open for days against a shared folder, and a tab that
 * is already loaded never re-fetches anything — no cache header can reach it.
 * So a colleague can sit on last week's build indefinitely while writing to
 * the same ledger as everyone else. Stamping each build lets the running page
 * compare itself against tools/build.json and offer a reload.
 *
 * The placeholder is opt-in per tool: a source without it locks exactly as
 * before. Timestamp-first so the id sorts chronologically and is obvious in a
 * bug report; random suffix so two publishes in the same second still differ.
 */
export const BUILD_ID_PLACEHOLDER = '__BUILD_ID__';

export function makeBuildId() {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, m => (m === 'T' ? 'T' : '-'));
  const rand = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
  return `${stamp}-${rand}`;
}

/**
 * Substitutes the build id into a tool's plaintext before it is encrypted.
 * Deliberately total: bad input returns something sane rather than throwing,
 * because a throw here aborts a publish part-way and leaves tools/ in a
 * half-written state.
 */
export function stampBuildId(plaintext, buildId) {
  const src = typeof plaintext === 'string' ? plaintext : '';
  if (typeof buildId !== 'string' || !buildId) return src;
  return src.split(BUILD_ID_PLACEHOLDER).join(buildId);
}

/**
 * Encrypts one tool's plaintext HTML into the { iv, ct } payload shape
 * embedded in its loader page.
 */
export async function encryptToolPayload(plaintext, keyB64) {
  return encryptText(plaintext, keyB64);
}

/**
 * Display titles that the slug cannot produce. A tool can be renamed without
 * changing its URL — the slug stays put so nobody's bookmark breaks — which
 * means the two drift apart deliberately.
 */
const TITLE_OVERRIDES = {
  'product-brain': 'Decision Register',
};

/** Turns a slug like "pid-tag-register" into "Pid Tag Register" for a page <title>. */
export function titleFromSlug(slug) {
  if (TITLE_OVERRIDES[slug]) return TITLE_OVERRIDES[slug];
  return slug
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * Renders a complete loader page for one gated tool: a design-system
 * unlock screen (anti-flash script, centered card) with the tool's
 * ciphertext embedded as JSON, plus the browser unlock module. The
 * decrypted plaintext never appears in this file — only { iv, ct }.
 */
export function renderLoaderPage(slug, payload, manifest) {
  const title = titleFromSlug(slug);
  const payloadJson = JSON.stringify(payload);
  // The salt/verifier travel IN the page, next to the ciphertext they belong
  // to. Every republish mints a new random salt, so when the page fetched the
  // manifest separately a browser holding a cached older copy would derive an
  // old key, pass the verifier check (that old manifest being self-consistent)
  // and then fail on the fresh payload — reported to the user as a vague
  // "something went wrong" rather than a wrong code. Shipping both together
  // makes a cross-build mismatch impossible.
  const manifestJson = JSON.stringify(manifest || {});
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} — Harvey Deason</title>
  <script>(function(){try{var s=localStorage.getItem('hd-mode');var d=s==='dark'||s==='light'?s:(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.dataset.mode=d;}catch(e){}})();</script>
  <link rel="stylesheet" href="/assets/css/site.css">
  <link rel="icon" href="/assets/img/seal.svg">
</head>
<body>
  <main class="vault">
    <div class="vault-card" id="vault-card">
      <span class="ico"><svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></span>
      <h1>Kept under lock</h1>
      <p class="sub">Enter the workshop code to open this instrument.</p>
      <form class="vault-form" id="vault-form" autocomplete="off" onsubmit="return false">
        <input class="vault-input" type="password" id="vault-input" aria-label="Workshop code" placeholder="Workshop code" autocomplete="off" required>
        <button class="btn btn-primary" type="submit">Unlock</button>
        <p class="vault-error" id="vault-error" role="alert"></p>
      </form>
    </div>
    <div class="vault-preview">
      <figure>
        <img src="/assets/img/previews/${slug}.webp" alt="Preview of ${title}" loading="lazy" decoding="async" width="1280" height="800">
        <figcaption>Preview — enter the code to use the live instrument.</figcaption>
      </figure>
    </div>
  </main>
  <script type="application/json" id="vault-manifest">${manifestJson}</script>
  <script type="application/json" id="vault-payload">${payloadJson}</script>
  <script type="module" src="/assets/js/vault.js"></script>
</body>
</html>
`;
}

/** Writes one loader page as tools/<slug>.html. */
export async function writeLoaderPage(toolsDir, slug, payload, manifest) {
  const dest = path.join(toolsDir, `${slug}.html`);
  await fs.writeFile(dest, renderLoaderPage(slug, payload, manifest), 'utf8');
  return dest;
}

/**
 * Asks one question on a shared readline interface with echo fully
 * suppressed (no characters, not even asterisks, are reflected to the
 * terminal). Works on Windows because it only relies on readline's own
 * line-writing hook, not raw-mode escape sequences.
 *
 * The interface must be reused across both passphrase prompts (not
 * recreated per-question) — otherwise any input buffered ahead of the
 * first newline is lost when the first interface closes, and the second
 * prompt hangs waiting for data that already arrived.
 */
function askHidden(rl, promptText) {
  return new Promise((resolve) => {
    rl._hiddenPrompt = promptText;
    rl.question(promptText, (answer) => {
      process.stdout.write('\n');
      resolve(answer);
    });
  });
}

/** Prompts twice; throws if the entries don't match or either is empty. */
export async function promptPassphraseTwice() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  // eslint-disable-next-line no-underscore-dangle -- documented Node workaround for hidden prompts
  // Redraw only the prompt label on each keystroke: typed characters stay
  // hidden, and the label no longer vanishes the moment typing begins.
  rl._writeToOutput = function redrawPromptOnly() {
    this.output.write(`\x1b[2K\x1b[0G${this._hiddenPrompt || ''}`);
  };

  let first;
  let second;
  try {
    first = await askHidden(rl, 'Workshop code: ');
    second = await askHidden(rl, 'Confirm workshop code: ');
  } finally {
    rl.close();
  }

  if (first.length === 0) {
    throw new Error('Workshop code cannot be empty.');
  }
  if (first !== second) {
    throw new Error('Workshop codes did not match. Aborting — nothing was written.');
  }

  return first;
}

async function main() {
  const filenames = await listSourceFiles(SRC_DIR);
  // Before the code is asked for: a stale page must not cost a typed passphrase, or be locked.
  const rules = JSON.parse(await fs.readFile(MUST_HAVE_PATH, 'utf8'));
  const lost = [];
  for (const filename of filenames) {
    const pageText = await fs.readFile(path.join(SRC_DIR, filename), 'utf8');
    const gone = missingMarkers(filename, pageText, rules);
    if (gone.length) lost.push(`${filename} has lost: ${gone.join('; ')}`);
    for (const e of scriptSyntaxErrors(pageText)) lost.push(`${filename} has a script that does not compile (${e}); it would break every button on the page.`);
  }
  if (lost.length) {
    throw new Error(['refusing to lock a page that is missing fixes already shipped (it is probably a stale copy of tools-src/).', ...lost.map((l) => '  ' + l), 'Nothing was written.'].join('\n'));
  }
  const passphrase = await promptPassphraseTwice();

  const manifest = await makeManifest(passphrase);
  const keyB64 = await deriveKey(passphrase, manifest.salt);
  // One id for the whole publish: every tool from this run reports the same
  // build, so build.json is a single answer rather than one per tool.
  const buildId = makeBuildId();

  await fs.mkdir(TOOLS_DIR, { recursive: true });

  let stampedCount = 0;
  for (const filename of filenames) {
    const slug = slugFromFilename(filename);
    const raw = await fs.readFile(path.join(SRC_DIR, filename), 'utf8');
    const plaintext = stampBuildId(raw, buildId);
    if (plaintext !== raw) stampedCount += 1;
    const payload = await encryptToolPayload(plaintext, keyB64);
    await writeLoaderPage(TOOLS_DIR, slug, payload, manifest);
    console.log(`${filename} -> ${slug}.html (${Buffer.byteLength(plaintext, 'utf8')} bytes)`);
  }

  await fs.writeFile(MANIFEST_PATH, JSON.stringify(manifest), 'utf8');
  // Written LAST, and unencrypted on purpose: a running tool fetches it
  // without needing the workshop code, so an out-of-date tab can be told to
  // reload even before anyone unlocks anything.
  await fs.writeFile(BUILD_PATH, JSON.stringify({ buildId, builtAt: new Date().toISOString() }), 'utf8');
  console.log(`vault-manifest.json written (${filenames.length} tool(s) locked)`);
  console.log(`build.json written — build ${buildId} (${stampedCount} tool(s) carry the stamp)`);
}

const isMainModule = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMainModule) {
  main().catch((err) => {
    console.error(`lock-tools: ${err.message}`);
    process.exitCode = 1;
  });
}
