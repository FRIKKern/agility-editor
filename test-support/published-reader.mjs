// The two website starters ship the same inline CSS and three landmarks. Only standalone links BarkUI.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { barkuiBaseCss } from '../scripts/lib/barkui-serve.mjs';
import { renderLiveCss, renderLiveHtml } from '../scripts/lib/live-page.mjs';
import starter from '../starters/site.mjs';
import { CI_FONT_CSS } from './chrome-env.mjs';
import { VIEW } from './view-tools.mjs';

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

/** Goes to a new page at `url`. The one before may stand at the same address and be just as ready, so it is left first,
 * as in look-tab.mjs. */
async function visit({ send, evaluate }, url) {
  equal((await send('Page.navigate', { url: 'about:blank' })).errorText, undefined);
  const left = () => evaluate("location.href === 'about:blank'").catch(() => false);
  for (let i = 0; i < 300 && !await left(); i++) await pause(50);
  ok(await left(), 'the page before was not left');
  equal((await send('Page.navigate', { url })).errorText, undefined);
}

export async function drawPublished(tab, name, sections, root, width, scale = 1) {
  const { send, evaluate } = tab;
  const isSite = name === 'site';
  if (!isSite) equal(name, 'standalone');
  const html = isSite ? await siteHtml(sections) : renderLiveHtml(sections[0], { cssHrefs: barkuiBaseCss })
    .replace('</head>', `<style>${renderLiveCss(sections[0])}</style></head>`);
  await send('Page.setFontSizes', { fontSizes: { standard: root, fixed: Math.round(root * 13 / 16) } });
  await resize(tab, width, scale);
  const url = new URL('/live', tab.server.url).href;
  await visit(tab, url);
  const ready = 'document.readyState === "complete" && location.href === ' + JSON.stringify(url);
  for (let i = 0; i < 300 && !await evaluate(ready).catch(() => false); i++) await pause(50);
  ok(await evaluate(ready), 'reader origin did not load');
  await evaluate(`document.open(); document.write(${JSON.stringify(html)}); document.close(); true`);
  for (let i = 0; i < 300 && !await evaluate(ready); i++) await pause(50);
  ok(await evaluate(ready), 'published page did not load');
  // document.open() removes the harness's optional font override with the previous document.
  if (process.env.CI_FONT === '1') {
    await evaluate(`document.head.appendChild(document.createElement('style')).textContent =
      ${JSON.stringify(CI_FONT_CSS)}`);
  }
  await evaluate('document.fonts.ready.then(() => true)');
  const state = await evaluate(`[innerWidth, document.documentElement.dataset.skin ?? null,
    document.querySelectorAll('link[rel=stylesheet]').length,
    [...document.querySelectorAll('[data-agility-page]')].map(el => el.localName)]`);
  deepEqual(state, isSite ? [width, null, 0, ['header', 'main', 'footer']] : [width, 'neutral', 2, []]);
}

export const renderers = ['/live', 'standalone', 'site', 'canvas'];

export async function show(tab, name, section, root, width, scale = 1) {
  if (name === 'site' || name === 'standalone') return drawPublished(tab, name, [section], root, width, scale);
  const { origin } = new URL(tab.server.url);
  const put = await fetch(origin + '/api/draft', { method: 'PUT', body: JSON.stringify({ section }) });
  equal(put.status, 200);
  const saved = await put.json();
  deepEqual(saved.section, section);
  const canvas = name === 'canvas';
  if (!canvas) equal(name, '/live');
  const url = origin + (canvas ? '/' : '/live?rev=' + encodeURIComponent(saved.rev));
  await tab.send('Page.setFontSizes', { fontSizes: { standard: root, fixed: root * 13 / 16 } });
  await resize(tab, width, scale);
  await visit(tab, url);
  const selector = canvas ? 'bp-agility [data-slot=agility-canvas]' : 'main[data-live] [data-section]';
  const ready = `document.readyState === 'complete' && location.href === ${JSON.stringify(url)}
    && document.querySelector('${selector}')?.dataset.section === ${JSON.stringify(section.id)}
    && ${canvas ? "document.querySelector('bp-agility').readOnly === false" : 'true'}`;
  for (let i = 0; i < 300 && !await tab.evaluate(ready).catch(() => false); i++) await pause(50);
  ok(await tab.evaluate(ready), name + ' did not open');
  await tab.evaluate('document.fonts.ready.then(() => true)');
}

// The editor remembers a selected width across window resizes. Choose its matching preset, or the
// next compact size up so the real fit cap brings it down to the actual phone window.
export async function previewWidth(tab, width) {
  const target = width <= 375 ? 375 : width < 430 ? 430 : width;
  const drawn = await tab.evaluate(`(async () => {
    const painted = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const view = document.querySelector('${VIEW}');
    view.click();
    for (let i = 0; i < 60 && view.getAttribute('aria-expanded') !== 'true'; i++) await painted();
    const item = document.querySelector('[aria-label="Preview width"] [value="${target}"]');
    if (!item.checkVisibility()) throw new Error('View does not open');
    item.click();
    await painted();
    view.click();
    await painted();
    const grid = document.querySelector('bp-agility [data-slot=agility-canvas]');
    return [grid.dataset.viewport, grid.getBoundingClientRect().width];
  })()`);
  deepEqual(drawn, [String(target), width], 'actual canvas preview width');
}
