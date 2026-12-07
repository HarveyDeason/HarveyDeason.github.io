// Generates the journal's static files from data/posts.json:
//   writing/<slug>/index.html   one page per essay
//   sitemap.xml, feed.xml, llms.txt
//   the essay list inside writing/index.html (between the essay-index markers)
//
//   node scripts/snapshot-posts.mjs     refresh the copy of the posts from WordPress
//   node scripts/build-journal.mjs      regenerate everything from it
//
// The output is committed: GitHub Pages serves static files and has no build step.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  SITE_ORIGIN, GENERATED_MARK, isSafeSlug, publishablePosts,
  renderEssayPage, renderSitemap, renderFeed, renderLlms, renderEssayList,
} from './journal-render.mjs';

const START = '<!-- essay-index:start -->';
const END = '<!-- essay-index:end -->';

// Pure: returns every generated file as repo-relative path -> content, plus why any post was skipped.
export function buildAll(posts, writingIndexHtml, origin = SITE_ORIGIN){
  const list = Array.isArray(posts) ? posts : [];
  const pub = publishablePosts(list);
  const skipped = [];
  const seen = new Set();
  for(const p of list){
    if(!p || typeof p !== 'object'){ skipped.push('(not a post): ignored'); continue; }
    const slug = String(p.slug).slice(0, 60);
    if(!isSafeSlug(p.slug)) skipped.push(`${slug}: unsafe slug`);
    else if(seen.has(p.slug)) skipped.push(`${slug}: duplicate slug`);
    else if(typeof p.html !== 'string' || !p.html.trim()) skipped.push(`${slug}: empty body`);
    if(isSafeSlug(p.slug)) seen.add(p.slug);
  }

  const a = writingIndexHtml.indexOf(START);
  const b = writingIndexHtml.indexOf(END);
  if(a < 0 || b < a) throw new Error('writing/index.html is missing the essay-index markers');
  const lineStart = writingIndexHtml.lastIndexOf('\n', a) + 1;
  const indent = /^[ \t]*/.exec(writingIndexHtml.slice(lineStart, a))[0];
  const listHtml = renderEssayList(pub).split('\n').map(l => indent + l).join('\n');

  const files = new Map();
  for(const p of pub) files.set(`writing/${p.slug}/index.html`, renderEssayPage(p, origin));
  files.set('sitemap.xml', renderSitemap(pub, origin));
  files.set('feed.xml', renderFeed(pub, origin));
  files.set('llms.txt', renderLlms(pub, origin));
  files.set('writing/index.html',
    writingIndexHtml.slice(0, a + START.length) + '\n' + listHtml + '\n' + indent + writingIndexHtml.slice(b));
  return { files, skipped };
}

const lf = s => s.replace(/\r\n/g, '\n');

// Writes only what changed (temp file then rename) and removes generated pages whose essay is gone.
// A directory is removed only if its index.html carries the generated mark: hand-made pages are never touched.
export function writeBuild(rootDir, files){
  let written = 0, unchanged = 0, deleted = 0;
  for(const [rel, content] of files){
    const f = path.join(rootDir, rel);
    let old = null;
    try{ old = fs.readFileSync(f, 'utf8'); }catch{}
    if(old !== null && lf(old) === lf(content)){ unchanged++; continue; }
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + '.tmp', content);
    fs.renameSync(f + '.tmp', f);
    written++;
  }
  const writingDir = path.join(rootDir, 'writing');
  for(const ent of fs.readdirSync(writingDir, { withFileTypes: true })){
    if(!ent.isDirectory() || !isSafeSlug(ent.name) || files.has(`writing/${ent.name}/index.html`)) continue;
    const idx = path.join(writingDir, ent.name, 'index.html');
    let text = '';
    try{ text = fs.readFileSync(idx, 'utf8'); }catch{ continue; }
    if(!text.includes(GENERATED_MARK)) continue;
    fs.rmSync(path.join(writingDir, ent.name), { recursive: true, force: true });
    deleted++;
  }
  return { written, unchanged, deleted };
}

function main(){
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const posts = JSON.parse(fs.readFileSync(path.join(rootDir, 'data', 'posts.json'), 'utf8'));
  const idx = fs.readFileSync(path.join(rootDir, 'writing', 'index.html'), 'utf8');
  const { files, skipped } = buildAll(posts, idx);
  const r = writeBuild(rootDir, files);
  console.log(`Journal build: ${files.size} files (${r.written} written, ${r.unchanged} unchanged), ${r.deleted} stale pages removed, ${skipped.length} posts skipped.`);
  for(const s of skipped) console.log('  skipped: ' + s);
}

if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href){
  try{ main(); }catch(e){ console.error(e.message); process.exit(1); }
}
