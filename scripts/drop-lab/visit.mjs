// Takes the pictures and the measures of the page's bottom in each way. Not a test of right or wrong.
import { mkdir, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { lookTab, query } from '../../test-support/look-tab.mjs';

const P = 'The market opens at eight, and the first strawberries are gone by nine. Come early, bring a bag, and ask the growers what is best today.';
const BLOCKS = [
  { id: 'h', type: 'heading', level: 1, heading: 'Saturday market by the harbour' },
  { id: 'p', type: 'paragraph', text: P },
  { id: 'img', type: 'figure', src: '/media/start-shape.png', alt: 'A triangle centered on a plain background.', caption: 'A study in simple shapes.' },
  { id: 'h2', type: 'heading', level: 2, heading: 'What to bring' },
  { id: 'l', type: 'list', items: ['A bag that can get wet', 'Coins for the parking', 'Something warm to drink', 'A friend'] },
  { id: 'p2', type: 'paragraph', text: P },
  { id: 'f', type: 'form', title: 'Ask a grower', questions: [{ label: 'Your question' }, { label: 'Your email' }], submit: 'Send' },
  { id: 'a', type: 'action', label: 'See the map', href: '/map' },
].map((block, i) => ({ ...block, wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const E = query('bp-agility');
const MEASURE = `(() => {
  const box = (node) => node && node.checkVisibility() ? node.getBoundingClientRect() : null;
  const bar = box(document.querySelector('[data-slot=agility-bar]')), aside = box(document.querySelector('.inspector'));
  const canvas = box([...document.querySelectorAll('bp-agility [data-slot$=canvas]')].find((n) => n.checkVisibility()));
  const beside = aside.left > 300, floor = beside ? innerHeight : Math.min(innerHeight, Math.max(0, aside.top));
  const seen = (r, top = 0) => r ? Math.max(0, Math.round(Math.min(r.bottom, floor) - Math.max(r.top, top))) : 0;
  const preview = [...document.querySelectorAll('#mail-preview, #tui-preview')].map(box).find(Boolean);
  const chosen = box(document.querySelector('[data-slot=agility-block][aria-selected=true]'));
  return { page: seen(canvas, bar.bottom), room: Math.round(Math.max(0, floor - Math.max(0, bar.bottom))), wide: Math.round(canvas.width),
    panel: Math.round(Math.max(0, Math.min(aside.bottom, innerHeight) - aside.top)), preview: seen(preview), chosen: seen(chosen, bar.bottom),
    chosenAll: chosen ? Math.round(chosen.height) : 0, scroll: Math.round(scrollY), inner: document.querySelector('.inspector').scrollHeight,
    fields: (() => { const b = document.querySelector('#all-fields'); const q = b?.checkVisibility() && b.getBoundingClientRect(); return q ? [Math.round(q.left), Math.round(q.top)] : null; })(), sideways: document.documentElement.scrollWidth > innerWidth };
})()`;
const only = (process.env.WAYS ?? '1,2,3').split(',').map(Number);
await mkdir('lab-out', { recursive: true });

for (const way of only) test(`way ${way}`, { timeout: 400000 }, async (t) => {
  const tab = await lookTab(t, BLOCKS, undefined, { mouse: true }), { evaluate, send, key } = tab;
  const calm = () => evaluate('new Promise((d) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => d(true), 120))))');
  const shot = async (name) => {
    await calm();
    console.log('SIZE', JSON.stringify({ way, name, ...await evaluate(MEASURE) }));
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 72 });
    await writeFile(`lab-out/w${way}-${name}.jpg`, Buffer.from(data, 'base64'));
  };
  const open = async (width, height, theme = 'light', large = false) => {
    await tab.view(width, theme, height);
    const n = Date.now();
    await tab.open(`/?way=${way}&n=${n}`, `${E}?.readOnly === false && !!${E}.section`, theme);
    if (large) await evaluate(`document.documentElement.style.fontSize = '200%'; true`);
    await wait(500);
  };
  const choose = async (...ids) => {
    await evaluate(`scrollTo(0, 0); ${E}.select([]); true`);
    await calm();
    await evaluate(ids.length === 1 ? `${E}.select(['${ids[0]}']); ${E}.focusBlock('${ids[0]}'); true` : `${E}.select(${JSON.stringify(ids)}); true`);
    await calm();
  };
  const all = async (on) => {
    await evaluate(`(() => { const b = document.querySelector('#all-fields'); if (b && (b.getAttribute('aria-expanded') === 'true') !== ${on}) b.click(); return true; })()`);
    await calm();
  };
  for (const [width, height, theme, large] of [[1440, 900, 'light'], [900, 900, 'light'], [390, 844, 'light'],
    ...(process.env.DARK ?? '').split(',').includes(String(way)) || way === 0 ? [[1440, 900, 'dark'], [390, 844, 'dark']] : [],
    [390, 844, 'light', true]]) {
    const at = `${width}-${theme}${large ? '-large' : ''}`;
    try {
      await open(width, height, theme, large);
      await shot(`${at}-nothing`);
      for (const [name, id] of [['heading', 'h'], ['paragraph', 'p'], ['picture', 'img'], ['list', 'l'], ['form', 'f'], ['action', 'a']]) {
        await choose(id);
        await shot(`${at}-${name}`);
        if (await evaluate(`!!document.querySelector('#all-fields')`)) {
          await all(true);
          await shot(`${at}-${name}-open`);
          await all(false);
        }
      }
      await choose('h', 'p');
      await shot(`${at}-two`);
      if (large) continue;
      await choose('p');
      for (const surface of ['email', 'tui']) {
        await tab.choose(surface);
        await wait(700);
        await evaluate('scrollTo(0, 0); true');
        await shot(`${at}-${surface}`);
      }
      await tab.choose('web');
      if (theme === 'light') {
        await evaluate(`${E}.select([]); document.querySelector('.details, .inspector > .panel ~ .panel')?.scrollIntoView({ block: 'end' }); scrollTo(0, 1e6); true`);
        await shot(`${at}-foot`);
      }
    } catch (error) { console.log(`STOPPED w${way} ${at}: ${error.message}`); }
  }
  // The keyboard's order after a chosen picture, and a half-written field.
  await open(1440, 900);
  const stops = async (id) => {
    await choose(id);
    const names = [];
    for (let i = 0; i < 16; i++) {
      await key('Tab', 'Tab');
      names.push(await evaluate(`(() => { const a = document.activeElement; return a.getAttribute('aria-label') || a.textContent.trim().slice(0, 30) || a.localName; })()`));
    }
    return names.join(' > ');
  };
  for (const id of ['h', 'img']) {
    try { console.log('TABS', way, id, await stops(id)); } catch (error) { console.log(`STOPPED tabs w${way}: ${error.message}`); }
  }
  const read = () => evaluate(`JSON.stringify([document.querySelector('.inspector [name=heading]')?.value, document.querySelector('.inspector [name=anchor]')?.value, ${E}.section.blocks[0].heading, document.querySelector('.inspector').hasAttribute('data-open'), document.activeElement?.getAttribute('name') ?? document.activeElement?.id ?? document.activeElement?.localName])`);
  try {
    await choose('h');
    await all(true);
    await evaluate(`document.querySelector('.inspector [name=anchor]').focus(); true`);
    await send('Input.insertText', { text: 'two words' }); // not allowed in a link target
    await evaluate(`document.querySelector('.inspector [name=heading]').focus(); true`);
    await evaluate(`document.querySelector('.inspector [name=heading]').select(); true`);
    await send('Input.insertText', { text: 'Half wri' });
    console.log('DRAFT', way, 'written', await read());
    await all(false);
    console.log('DRAFT', way, 'after closing', await read());
    await shot('draft-closed');
    await choose('p');
    await choose('h');
    console.log('DRAFT', way, 'after another block and back', await read());
    await shot('draft-back');
  } catch (error) { console.log(`STOPPED draft w${way}: ${error.message}`); }
});
