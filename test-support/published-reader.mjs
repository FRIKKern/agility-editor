// The two website starters ship the same inline CSS and three landmarks. Only standalone links BarkUI.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { barkuiBaseCss } from '../scripts/lib/barkui-serve.mjs';
import { renderLiveCss, renderLiveHtml } from '../scripts/lib/live-page.mjs';
import starter from '../starters/site.mjs';

export async function siteHtml(sections) {
  const seam = (path) => import(new URL('../starters/' + path + '/lib/agility.mjs', import.meta.url).href);
  const { astroAnswer } = await seam('astro/src');
  const { nextResponse, siteDocument } = await seam('next');
  const site = { ...starter, pages: [{ ...starter.pages[0], sections }] };
  const options = { site, env: {} };
  const next = await nextResponse('/', options);
  equal(next.status, 200);
  const html = await next.text();
  const astro = await astroAnswer('/', options);
  equal(astro.kind, 'page');
  equal(html, siteDocument(astro));
  return html;
}

export const resize = (tab, width, deviceScaleFactor = 1) => tab.send('Emulation.setDeviceMetricsOverride',
  { width, height: 900, deviceScaleFactor, mobile: false });

export async function drawPublished(tab, name, sections, root, width, scale = 1) {
  const { send, evaluate } = tab;
  const isSite = name === 'site';
  if (!isSite) equal(name, 'standalone');
  const html = isSite ? await siteHtml(sections) : renderLiveHtml(sections[0], { cssHrefs: barkuiBaseCss })
    .replace('</head>', `<style>${renderLiveCss(sections[0])}</style></head>`);
  await send('Page.setFontSizes', { fontSizes: { standard: root, fixed: Math.round(root * 13 / 16) } });
  await resize(tab, width, scale);
  const url = new URL('/live', tab.server.url).href;
  equal((await send('Page.navigate', { url })).errorText, undefined);
  const ready = 'document.readyState === "complete" && location.href === ' + JSON.stringify(url);
  for (let i = 0; i < 300 && !await evaluate(ready).catch(() => false); i++) await pause(50);
  ok(await evaluate(ready), 'reader origin did not load');
  await evaluate(`document.open(); document.write(${JSON.stringify(html)}); document.close(); true`);
  for (let i = 0; i < 300 && !await evaluate(ready); i++) await pause(50);
  ok(await evaluate(ready), 'published page did not load');
  await evaluate('document.fonts.ready.then(() => true)');
  const state = await evaluate(`[innerWidth, document.documentElement.dataset.skin ?? null,
    document.querySelectorAll('link[rel=stylesheet]').length,
    [...document.querySelectorAll('[data-agility-page]')].map(el => el.localName)]`);
  deepEqual(state, isSite ? [width, null, 0, ['header', 'main', 'footer']] : [width, 'neutral', 2, []]);
}
