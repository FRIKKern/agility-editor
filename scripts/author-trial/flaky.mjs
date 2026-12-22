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
const all = [...many(10, 'short', 'light', 0, ''), ...many(10, 'short', 'dark', 0, ''), ...many(3, 'long', 'light', 0, ''), ...[5, 20, 40, 60, 900].flatMap((from) => many(2, 'long', 'light', from, '')),
  ...many(3, 'short', 'light', 0, 'another width chosen'), ...many(3, 'long', 'light', 0, 'away and back'), ...many(3, 'long', 'light', 900, 'away and back'), ...many(2, 'long', 'light', 0, 'an address with #'),
  ...many(3, 'long', 'light', 0, 'the author scrolls first'), ...many(3, 'long', 'light', 1, ''),
  ...[60, 150, 300, 600].flatMap((ms) => [0, 900].flatMap((from) => ['reloaded again after', 'left for another page after'].flatMap((how) => many(2, 'long', 'light', from, `${how} ${ms} ms`)))), ];
test('the way back', { concurrency: 3 }, async (t) => {
  await Promise.all(all.map(([page, scheme, from, way], n) => t.test(`${n} ${page} ${scheme} ${from} ${way}`, { timeout: 60000 }, async (s) => {
    const tab = await openEditor(s, 390, scheme, page === 'long' ? long : () => {}), { send, evaluate, click } = tab, back = [], seen = [];
    await ciFont(send); await send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: LOW });
    const home = `${await evaluate('location.origin')}/?again${way.endsWith('#') ? '#proof-status' : ''}`;
    await send('Page.navigate', { url: home }); await pause(300); await tab.ready(); await pause(700);
    if (way.startsWith('another')) { await evaluate(`[...document.querySelectorAll('[data-slot=agility-viewport-tools] [role=radio]')].find((i) => i.textContent.trim() === '430 px').click()`); await pause(400); }
    await evaluate(`scrollTo({ top: ${from}, behavior: 'instant' })`); await pause(300);
    for (let i = 0; i < 3; i++) {
      if (way === 'away and back') { await send('Page.navigate', { url: 'about:blank' }); await pause(400); const { currentIndex, entries } = await send('Page.getNavigationHistory');
        await send('Page.navigateToHistoryEntry', { entryId: entries[currentIndex - 1].id }); } else await send('Page.reload');
      const early = /(\d+) ms$/.exec(way);
      if (early) { await pause(Number(early[1])); if (way.startsWith('reloaded')) await send('Page.reload'); else {
        await send('Page.navigate', { url: 'about:blank' }); await pause(400); const { currentIndex, entries } = await send('Page.getNavigationHistory');
        await send('Page.navigateToHistoryEntry', { entryId: entries[currentIndex - 1].id }); } }
      if (way.startsWith('the author')) { for (let k = 0; k < 60 && !(await evaluate(`!!document.querySelector('[data-slot=agility-block]')`).catch(() => false)); k++) await pause(10);
        await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 200, y: 300, deltaX: 0, deltaY: 250 }); }
      await pause(300); await tab.ready(); await pause(900);
      back.push(await evaluate('Math.round(scrollY)')); seen.push(await evaluate('Math.round(low) + " px in " + Math.round(wrong) + " ms"'));
      if (way.startsWith('the author')) { await evaluate(`scrollTo(0, 0)`); await pause(300); }
    }
    let email = '';
    if (!from && !way) { await click(EMAIL); await pause(1500); email = await evaluate(`!!document.querySelector('#mail-preview iframe')?.srcdoc`) ? ' | Email opened' : ' | EMAIL MISSED'; }
    s.diagnostic(`BACK ${page} ${scheme} from ${from}${way && `, ${way}`} | back at ${back}${from || way.startsWith('the author') || way.endsWith('#') ? '' : ` | seen down ${seen.join(', ')}`} | restores ${await evaluate('history.scrollRestoration')}${email}`);
  })));
});
