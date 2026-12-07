// Writes data/posts.json: a copy of the journal posts kept on this site, used by
// assets/js/wordpress.js only when a visitor's browser cannot reach WordPress.
//
//   node scripts/snapshot-posts.mjs            refresh the copy
//   node scripts/snapshot-posts.mjs --force    allow it to shrink (a post was deleted)
//
// Run it after publishing a new essay, then commit data/posts.json. It never
// overwrites the file with an empty or smaller list unless --force is given, so
// a partial or failed WordPress answer cannot wipe the fallback.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { normalizePost } from '../assets/js/wordpress.js';

const SITE = 'harveydeason.wordpress.com';
const BASE = `https://public-api.wordpress.com/wp/v2/sites/${SITE}/posts`;
const QUERY = '_embed=wp:featuredmedia&_fields=id,slug,date,title,excerpt,content,_links,_embedded&per_page=100';

// Reads every page of posts and returns them normalised (newest first, as WordPress sends them).
export async function buildSnapshot(fetchFn = fetch){
  const first = await fetchFn(`${BASE}?${QUERY}`);
  if(!first.ok) throw new Error('WordPress API error ' + first.status);
  let posts = (await first.json()).map(normalizePost);
  const pages = Number(first.headers?.get?.('X-WP-TotalPages')) || 1;
  for(let page = 2; page <= pages; page++){
    const more = await fetchFn(`${BASE}?${QUERY}&page=${page}`);
    // Unlike the live page, a snapshot must be complete: fail rather than save half.
    if(!more.ok) throw new Error('WordPress API error ' + more.status + ' on page ' + page);
    posts = posts.concat((await more.json()).map(normalizePost));
  }
  return posts;
}

// Decides whether a new list may replace the old file. Returns a reason string if not.
export function refuseReason(next, existingCount, force = false){
  if(!Array.isArray(next) || next.length === 0) return 'WordPress returned no posts';
  if(!force && existingCount > next.length) return `would shrink the copy from ${existingCount} to ${next.length} posts (use --force if a post was deleted)`;
  return null;
}

async function main(){
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'posts.json');
  const force = process.argv.includes('--force');
  let existing = 0;
  try{ const old = JSON.parse(fs.readFileSync(file, 'utf8')); if(Array.isArray(old)) existing = old.length; }catch{}
  const posts = await buildSnapshot();
  const why = refuseReason(posts, existing, force);
  if(why){ console.error('Not written: ' + why); process.exit(1); }
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(posts) + '\n');
  fs.renameSync(tmp, file);
  console.log(`Wrote ${posts.length} posts to data/posts.json (${Math.round(fs.statSync(file).size / 1024)} KB)`);
}

if(process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href){
  main().catch(e => { console.error(e.message); process.exit(1); });
}
