// The browser's way back after a reload at 390 px, in five ways of opening the page, from the top, 40 px and 900 px.
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
const at = (path) => import(`${process.cwd()}/${path}`);
const [{ openEditor }, { ciFont }] = await Promise.all([at('test-support/dev-editor-tab.mjs'), at('test-support/chrome-env.mjs')]);
const WAYS = { 'first visit, 200 %': [32, 0, 0], 'larger text, a reload at once': [16, 32, 0], 'larger text, 2 s, a reload': [16, 32, 2000],
  'a reload, 200 % all along': [32, 32, 500], 'a reload, 100 %': [16, 16, 500] };
const EMAIL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=email]';
const long = (section) => { for (let i = 0; i < 20; i++) { section.blocks.push({ id: 'x' + i, type: 'paragraph', text: ('Line ' + i + ' of the article. ').repeat(14) });
  for (const [name, frame] of Object.entries(section.layout.frames)) if (frame.places) frame.places['x' + i] = { area: name === 'wide' ? [20 + i, 5, 21 + i, 21] : [30 + i, 1, 31 + i, 9] }; } };
const all = Object.entries(WAYS).flatMap(([name, how]) => [['short', 0, 5], ['long', 0, 2], ['long', 40, 2], ['long', 900, 2]].flatMap(([page, from, times]) =>
  name.startsWith('first') && from ? [] : Array.from({ length: times }, () => [name, ...how, page, from])));
test('the way back', { concurrency: 3 }, async (t) => {
  await Promise.all(all.map(([name, first, then, wait, page, from], n) => t.test(`${n} ${name} ${page} ${from}`, { timeout: 60000 }, async (s) => {
    const tab = await openEditor(s, 390, 'light', page === 'long' ? long : () => {}), { send, evaluate, click } = tab;
    const size = (px) => send('Page.setFontSizes', { fontSizes: { standard: px, fixed: Math.round(px * 13 / 16) } });
    await ciFont(send); await size(first);
    await send('Page.navigate', { url: `${await evaluate('location.origin')}/?again` });
    await pause(300); await tab.ready(); await pause(500);
    const opened = await evaluate('scrollY'), back = [];
    if (then) {
      await size(then); if (wait) await pause(wait);
      await evaluate(`scrollTo({ top: ${from}, behavior: 'instant' })`); await pause(from ? 400 : 0);
      for (let i = 0; i < 2; i++) { await send('Page.reload'); await pause(300); await tab.ready(); await pause(700); back.push(await evaluate('Math.round(scrollY)')); }
    }
    let email = '';
    if (!from) { await click(EMAIL); await pause(1500); email = await evaluate(`!!document.querySelector('#mail-preview iframe')?.srcdoc`) ? ' | Email opened' : ' | EMAIL MISSED'; }
    s.diagnostic(`BACK ${name} | ${page} page from ${from} | opened at ${opened}${then ? `, back at ${back}` : ''}${email}`);
  })));
});
