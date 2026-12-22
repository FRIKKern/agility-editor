// The browser's way back after a reload at 390 px, in five ways of opening the page, from the top, 40 px and 900 px.
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
const at = (path) => import(`${process.cwd()}/${path}`);
const [{ openEditor }, { ciFont }] = await Promise.all([at('test-support/dev-editor-tab.mjs'), at('test-support/chrome-env.mjs')]);
const EMAIL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=email]';
const css = (text) => `(() => { const put = () => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(text)}; document.documentElement.append(s); };
  if (document.documentElement) put(); else new MutationObserver((_, o) => { if (document.documentElement) { o.disconnect(); put(); } }).observe(document, { childList: true }); })()`;
const BAR = '[data-slot=agility-bar]';
const WAYS = { 'as it is': '', 'header no anchor': css('.top,.top *{overflow-anchor:none!important}'),
  'header and bar no anchor': css(`.top,.top *,${BAR},${BAR} *{overflow-anchor:none!important}`), 'nothing an anchor': css('*{overflow-anchor:none!important}'),
  'restoration by hand': "history.scrollRestoration = 'manual'", 'bar not sticky': css(`${BAR}{position:static!important}`),
  'no scroll padding': css('html{scroll-padding:0!important}'), 'editor not clipped': css('bp-agility{overflow:visible!important}') };
const LOG = `(() => { window.told = []; let last = ''; const r = (s) => { const b = document.querySelector(s)?.getBoundingClientRect(); return b ? Math.round(b.top) + '+' + Math.round(b.height) : '-'; };
  const step = () => { const now = 'y ' + Math.round(scrollY) + ' of ' + document.documentElement.scrollHeight + ' top ' + r('.top') + ' nav-end ' + r('[data-slot=agility-header-end]') + ' add ' + r('[data-slot=agility-block-popover]')
    + ' more ' + r('#more') + ' check ' + r('#check') + ' bar ' + r('[data-slot=agility-bar]') + ' canvas ' + r('[data-slot=agility-canvas]') + ' state ' + document.readyState;
    if (now !== last) told.push(Math.round(performance.now()) + ' ' + (last = now)); if (performance.now() < 5000) requestAnimationFrame(step); }; requestAnimationFrame(step); })()`;
const all = [...Object.keys(WAYS).flatMap((name) => Array.from({ length: 6 }, () => [name, 0])),
  ...['as it is', 'header and bar no anchor'].flatMap((name) => [5, 20, 60].flatMap((from) => [[name, from], [name, from]]))];
test('the way back', { concurrency: 3 }, async (t) => {
  await Promise.all(all.map(([name, from], n) => t.test(`${n} ${name} ${from}`, { timeout: 60000 }, async (s) => {
    const tab = await openEditor(s, 390, 'light', () => {}), { send, evaluate, click } = tab, back = [];
    await ciFont(send); await send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
    if (WAYS[name]) await send('Page.addScriptToEvaluateOnNewDocument', { source: WAYS[name] });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: LOG });
    await send('Page.navigate', { url: `${await evaluate('location.origin')}/?again` });
    await pause(300); await tab.ready(); await pause(500);
    await evaluate(`scrollTo({ top: ${from}, behavior: 'instant' })`); await pause(300);
    let log = [];
    for (let i = 0; i < 3; i++) { await send('Page.reload'); await pause(300); await tab.ready(); await pause(700); back.push(await evaluate('Math.round(scrollY)')); if (!i) log = await evaluate('told'); }
    s.diagnostic(`BACK ${name} | from ${from} | back at ${back}`);
    if (n % 6 === 0 && n < 48) for (const line of log.slice(0, 14)) s.diagnostic(`LOG ${name}: ${line}`);
  })));
});
