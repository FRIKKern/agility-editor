// The browser's own way back after a reload, with the bar's scroll padding there or not as the page is left and as it opens.
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
const at = (path) => import(`${process.cwd()}/${path}`);
const [{ openEditor }, { ciFont }] = await Promise.all([at('test-support/dev-editor-tab.mjs'), at('test-support/chrome-env.mjs')]);
// data-off on html takes the padding away: while the page opens, and again as it is left.
const code = (opening, leaving) => `(() => { const off = (on) => document.documentElement?.toggleAttribute('data-off', on);
  const put = () => { if (!document.documentElement) return requestAnimationFrame(put); const s = document.createElement('style');
    s.textContent = 'html[data-off]{scroll-padding-top:0!important}'; document.documentElement.append(s); off(${opening}); };
  if (document.documentElement) put(); else new MutationObserver((_, o) => { if (document.documentElement) { o.disconnect(); put(); } })
    .observe(document, { childList: true });
  setTimeout(() => off(false), 2500);
  addEventListener('beforeunload', () => { off(${leaving}); getComputedStyle(document.documentElement).scrollPaddingTop; }); })()`;
const WAYS = { 'as it is': [false, false], 'none as it opens': [true, false], 'none as it is left': [false, true], 'none at both': [true, true] };
const SEEN = `(() => { const b = (id) => Math.round(document.querySelector('[data-slot=agility-canvas] [data-block-id=' + id + ']').getBoundingClientRect().top * 10) / 10;
  return JSON.stringify({ y: Math.round(scrollY), h1: b('h1'), x9: b('x9'), pad: getComputedStyle(document.documentElement).scrollPaddingTop }); })()`;
const long = (section) => { for (let i = 0; i < 20; i++) { section.blocks.push({ id: 'x' + i, type: 'paragraph', text: ('Line ' + i + ' of the article. ').repeat(14) });
  for (const [name, frame] of Object.entries(section.layout.frames)) if (frame.places) frame.places['x' + i] = { area: name === 'wide' ? [20 + i, 5, 21 + i, 21] : [30 + i, 1, 31 + i, 9] }; } };
test('the way back', { concurrency: 3 }, async (t) => {
  const all = [];
  for (const [width, font] of [[390, 16], [390, 32], [1440, 16]]) for (const place of [0, 40, 900]) for (const [name, how] of Object.entries(WAYS)) all.push([width, font, place, name, how]);
  await Promise.all(all.map(([width, font, place, name, how]) => t.test(`${width} ${font} ${place} ${name}`, { timeout: 60000 }, async (s) => {
    const tab = await openEditor(s, width, 'light', long), { send, evaluate } = tab;
    await ciFont(send);
    await send('Page.setFontSizes', { fontSizes: { standard: font, fixed: Math.round(font * 13 / 16) } });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: code(...how) });
    await send('Page.navigate', { url: `${await evaluate('location.origin')}/?again` });
    await pause(300); await tab.ready(); await pause(2800);
    await evaluate(`scrollTo({ top: ${place}, behavior: 'instant' })`); await pause(500);
    const was = await evaluate(SEEN), turns = [];
    for (let i = 0; i < 2; i++) { await send('Page.reload'); await pause(300); await tab.ready(); await pause(3000); turns.push(await evaluate(SEEN)); }
    const y = (x) => { const v = JSON.parse(x); return v.y; }, off = (x) => Math.round(JSON.parse(x).x9 - JSON.parse(was).x9);
    s.diagnostic(`BACK ${width} px ${font} | from ${place} | ${name} | y ${y(was)} -> ${turns.map(y)} | words moved ${turns.map(off)} px | ${JSON.parse(was).pad}`);
  })));
});
