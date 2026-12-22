// What scrolls the page as it opens at 390 px: every call that can scroll, and the page's place, in five ways of opening it.
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
const at = (path) => import(`${process.cwd()}/${path}`);
const [{ openEditor }, { ciFont }] = await Promise.all([at('test-support/dev-editor-tab.mjs'), at('test-support/chrome-env.mjs')]);
const WATCH = `(() => { const now = () => Math.round(performance.now()); window.told = []; let last = -1, high = 0;
  const tell = (what) => { if (told.length < 60) told.push(now() + ' ' + what); };
  const where = () => scrollY + ' of ' + document.documentElement?.scrollHeight + ' header ' + Math.round(document.querySelector('.top')
    ?.getBoundingClientRect().height ?? -1) + ' bar ' + Math.round(document.querySelector('[data-slot=agility-bar]')?.getBoundingClientRect().top ?? -1)
    + ' editor min ' + (document.querySelector('bp-agility')?.style.minBlockSize || '-') + ' pad ' + document.documentElement?.style.scrollPaddingTop;
  const stack = () => new Error().stack.split('\\n').slice(3, 7).map((l) => l.trim().replace(/https?:\\/\\/[^/]+/, '')).join(' < ');
  for (const [on, names] of [[window, ['scrollTo', 'scrollBy', 'scroll']], [Element.prototype, ['scrollIntoView', 'scrollBy', 'scrollTo', 'focus']],
    [HTMLElement.prototype, ['focus']]]) for (const name of names) { const was = on[name]; if (typeof was !== 'function' || !Object.hasOwn(on, name)) continue;
    on[name] = function (...args) { tell('CALL ' + name + ' ' + JSON.stringify(args[0] ?? '') + ' ' + stack()); const out = was.apply(this, args);
      tell('  then ' + where()); return out; }; }
  const step = () => { const seen = where(); if (seen !== last) tell('at ' + (last = seen)); if (performance.now() < 8000) requestAnimationFrame(step); };
  requestAnimationFrame(step);
  window.addEventListener('scroll', () => tell('SCROLL ' + where()), true);
  tell('nav ' + performance.getEntriesByType('navigation')[0]?.type + ' restore ' + history.scrollRestoration + ' kept '
    + JSON.stringify({ ...sessionStorage }));
})()`;
const WAYS = { 'first visit, 200 %': [32, false, 0], 'text made larger, then a reload at once': [16, 32, 0],
  'text made larger, 2 s, a reload': [16, 32, 2000], 'a reload, 200 % all along': [32, 32, 500], 'a reload, 100 %': [16, 16, 500] };
const TIMES = process.cwd().includes('main') ? 3 : 5;
test('how it opens', { concurrency: 3 }, async (t) => {
  await Promise.all(Object.entries(WAYS).flatMap(([name, [first, then, wait]]) => Array.from({ length: TIMES }, (_, i) =>
    t.test(`${name} ${i + 1}`, { timeout: 60000 }, async (s) => {
      const tab = await openEditor(s, 390, 'light', () => {}), { send, evaluate } = tab, size = (n) => send('Page.setFontSizes',
        { fontSizes: { standard: n, fixed: Math.round(n * 13 / 16) } });
      await ciFont(send);
      await send('Page.addScriptToEvaluateOnNewDocument', { source: WATCH });
      await size(first);
      await send('Page.navigate', { url: `${await evaluate('location.origin')}/?again` });
      await pause(300); await tab.ready(); await pause(400);
      const before = await evaluate('[scrollY, ...told]');
      if (then) {
        await size(then); if (wait) await pause(wait);
        const left = await evaluate('scrollY'), more = await evaluate(`told.slice(${before.length - 1})`);
        await send('Page.reload'); await pause(300); await tab.ready(); await pause(400);
        const after = await evaluate('[scrollY, ...told]');
        s.diagnostic(`WAY ${name}: opened at ${before[0]}, left at ${left}, came back at ${after[0]}`);
        if (i < 2) for (const line of ['-- before', ...before.slice(1), '-- text larger', ...more, '-- after the reload', ...after.slice(1)]) s.diagnostic(String(line).slice(0, 330));
      } else { s.diagnostic(`WAY ${name}: opened at ${before[0]}`); if (i < 1) for (const line of before.slice(1)) s.diagnostic(String(line).slice(0, 330)); }
    }))));
});
