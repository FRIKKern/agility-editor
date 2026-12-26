// Puts a page an author wrote in an earlier run on the dev server, so the next day can start from it.
import { readFileSync } from 'node:fs';

export async function seed(url, name) {
  const { section, fields } = JSON.parse(readFileSync(new URL(`./${name}.json`, import.meta.url), 'utf8'));
  const at = new URL('/api/draft', url), { rev } = await (await fetch(at)).json();
  const done = await fetch(at, { method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ section, fields, rev }) });
  if (!done.ok) throw new Error(`the article was refused: ${done.status} ${await done.text()}`);
}

/** When the page first shows a block, and when it first takes typing. */
export const OPENED = `(() => { const seen = window.__opened = {};
  const tick = () => { const ed = document.querySelector('bp-agility');
    if (!seen.block && document.querySelector('[data-block-id]')) seen.block = Math.round(performance.now());
    if (!seen.ready && seen.block && ed && ed.readOnly === false) seen.ready = Math.round(performance.now());
    if (!seen.ready) requestAnimationFrame(tick); };
  requestAnimationFrame(tick); })()`;

export const slowly = (me, ms) => me.tab.send('Network.emulateNetworkConditions', { offline: false, latency: ms,
  downloadThroughput: -1, uploadThroughput: -1 });
export const inject = (me, source) => me.tab.send('Page.addScriptToEvaluateOnNewDocument', { source });
export const words = async (url) => JSON.stringify((await (await fetch(new URL('/api/draft', url))).json()).section);
