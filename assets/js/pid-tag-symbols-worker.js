// assets/js/pid-tag-symbols-worker.js
// Sorts a sheet's tags into those with a symbol drawn beside them and those without (assets/js/pid-tag-symbols.js), off the page's thread.
// Receives one message with a page's operator list, text items, tags and the library; posts one result. It holds nothing between runs.
// The result is { kept, notTags, skipped } or null when the sheet could not be read, in which case the page keeps every tag.
import { pagePaths } from './pid-symbols.js';
import { splitTagsBySymbol } from './pid-tag-symbols.js';

self.onmessage = ev => {
  try {
    const d = ev.data || {};
    const paths = pagePaths(d.fnArray, d.argsArray, d.OPS, d.viewportTransform);
    const result = splitTagsBySymbol({ paths, textItems: d.textItems, viewportTransform: d.viewportTransform, tags: d.tags, pageSize: d.pageSize,
      library: d.library, lookups: d.lookups, options: d.options && typeof d.options === 'object' ? d.options : undefined });
    self.postMessage({ type: 'result', result });
  } catch (e) {
    self.postMessage({ type: 'result', result: null });
  }
};
