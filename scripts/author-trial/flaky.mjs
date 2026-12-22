// The browser's way back after a reload at 390 px, in five ways of opening the page, from the top, 40 px and 900 px.
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
const at = (path) => import(`${process.cwd()}/${path}`);
const [{ openEditor }, { ciFont }] = await Promise.all([at('test-support/dev-editor-tab.mjs'), at('test-support/chrome-env.mjs')]);
const EMAIL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=email]';
// The furthest from its place the page was seen, and for how long, from the first frame on.
const LOW = `(() => { window.low = 0; window.wrong = 0; let was = 0; const look = (now) => { if (scrollY > 0) { low = Math.max(low, scrollY); if (was) wrong += now - was; } was = now;
  if (now < 6000) requestAnimationFrame(look); }; requestAnimationFrame(look); })()`;
const long = (section) => { for (let i = 0; i < 20; i++) { section.blocks.push({ id: 'x' + i, type: 'paragraph', text: ('Line ' + i + ' of the article. ').repeat(14) });
  for (const [name, frame] of Object.entries(section.layout.frames)) if (frame.places) frame.places['x' + i] = { area: name === 'wide' ? [20 + i, 5, 21 + i, 21] : [30 + i, 1, 31 + i, 9] }; } };
const many = (n, ...what) => Array.from({ length: n }, () => what);
const START = `window.began = history.scrollRestoration;`;
const all = [30, 50, 120, 250, 450, 700, 1000].flatMap((ms) => ['reloaded', 'left'].flatMap((how) => many(2, how, ms)));
test('left before it was done', { concurrency: 3 }, async (t) => {
  await Promise.all(all.map(([how, ms], n) => t.test(`${n} ${how} ${ms}`, { timeout: 60000 }, async (s) => {
    const tab = await openEditor(s, 390, 'light', long), { send, evaluate } = tab;
    await ciFont(send); await send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: START });
    await send('Page.navigate', { url: `${await evaluate('location.origin')}/?again` }); await pause(300); await tab.ready(); await pause(700);
    const reload = async () => { await send('Page.reload').catch(() => {}); await pause(300); await tab.ready(); await pause(900); };
    const said = async () => evaluate(`began + '/' + history.scrollRestoration + ' ' + Math.round(scrollY)`);
    await send('Page.reload'); await pause(ms);
    const early = await evaluate(`document.readyState + ' ' + history.scrollRestoration`).catch(() => 'gone');
    if (how === 'left') { await send('Page.navigate', { url: 'about:blank' }); await pause(400); const { currentIndex, entries } = await send('Page.getNavigationHistory');
      await send('Page.navigateToHistoryEntry', { entryId: entries[currentIndex - 1].id }); await pause(300); await tab.ready(); await pause(900); } else await reload();
    const first = await said(); // began as / is now
    await evaluate(`scrollTo({ top: 900, behavior: 'instant' })`); await pause(400);
    await reload(); const second = await said(); await reload(); const third = await said();
    s.diagnostic(`BACK ${how} | from the top, at ${early} | then ${first} | from 900: ${second} | ${third}`);
  })));
});
