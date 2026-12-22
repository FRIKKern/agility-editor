// Takes the pictures and the measures of the panel's line, closed and open. Not a test of right or wrong.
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
  { id: 'q', type: 'quote', text: 'Buy the bread first.', attribution: 'A baker' },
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
    fields: (() => { const b = document.querySelector('#all-fields'); const q = b?.checkVisibility() && b.getBoundingClientRect(); return q ? [Math.round(q.left), Math.round(q.top)] : null; })(), air: (() => { const r = (n) => document.querySelector('.inspector ui-button[aria-label="' + n + '"] [data-slot=button]')?.getBoundingClientRect(); const a = r('Layout'), b = r('Delete block'); return a && b && a.width ? Math.round(b.left - a.right) : null; })(), sideways: document.documentElement.scrollWidth > innerWidth };
})()`;
const LINE = `(() => {
  const spot = (selector) => { const n = document.querySelector('.inspector ' + selector), r = n?.checkVisibility() && n.getBoundingClientRect();
    return r ? [Math.round(r.left), Math.round(r.top), Math.round(r.width)] : null; };
  const button = (name) => spot('ui-button[aria-label="' + name + '"] [data-slot=button]'), aside = document.querySelector('.inspector');
  const title = document.getElementById('block-inspector-label'), group = document.querySelector('.inspector [data-in-line]:not([hidden])');
  return { add: spot('[data-slot=agility-panel-add] button'), details: button('Details'), layout: button('Layout'), del: button('Delete block'),
    choose: button('Choose image…'), alt: spot('[name=alt]'), href: spot('[name=href]'), level: spot('[name=level]'),
    nameCut: title.scrollWidth - title.clientWidth, over: [aside.scrollWidth - aside.clientWidth, group ? group.scrollWidth - group.clientWidth : 0],
    state: ['data-line', 'data-open', 'data-low'].map((a) => aside.getAttribute(a)).join('/'),
    said: [...document.querySelector('[data-slot=agility-said-line]').children].filter((n) => !n.hidden).map((n) => n.textContent).join(' | ') };
})()`;
await mkdir('lab-out', { recursive: true });

test('the line', { timeout: 780000 }, async (t) => {
  const tab = await lookTab(t, BLOCKS, undefined, { mouse: true }), { evaluate, send, key } = tab;
  const calm = () => evaluate('new Promise((d) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => d(true), 120))))');
  const shot = async (name) => {
    await calm();
    console.log('SIZE', JSON.stringify({ name, ...await evaluate(MEASURE), ...await evaluate(LINE) }));
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 72 });
    await writeFile(`lab-out/L-${name}.jpg`, Buffer.from(data, 'base64'));
  };
  const open = async (width, height, theme = 'light', font = 16, forced = false) => {
    await send('Page.setFontSizes', { fontSizes: { standard: font, fixed: Math.round(font * 13 / 16) } });
    await tab.view(width, theme, height);
    if (forced) await send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }, { name: 'prefers-color-scheme', value: theme }] });
    await tab.open(`/?n=${Date.now()}`, `${E}?.readOnly === false && !!${E}.section`, theme);
    await wait(500);
  };
  const choose = async (...ids) => {
    await evaluate(`scrollTo(0, 0); ${E}.select([]); true`);
    await calm();
    await evaluate(ids.length === 1 ? `${E}.select(['${ids[0]}']); ${E}.focusBlock('${ids[0]}'); true` : `${E}.select(${JSON.stringify(ids)}); true`);
    await calm();
  };
  const at = (selector) => evaluate(`(() => { const r = ${query(selector)}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  const mouse = (type, p, buttons = 0) => send('Input.dispatchMouseEvent', { type, ...p, buttons, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', clickCount: 1 });
  const press = async (selector) => { const p = await at(selector); await mouse('mouseMoved', p); await mouse('mousePressed', p, 1); await mouse('mouseReleased', p); await calm(); };
  const button = (name) => `.inspector ui-button[aria-label="${name}"] [data-slot=button]`;
  const DETAILS = button('Details');
  const step = async (name, run) => { try { await run(); } catch (error) { console.log(`STOPPED ${name}: ${error.message}`); } };
  const KINDS = [['heading', 'h'], ['paragraph', 'p'], ['picture', 'img'], ['list', 'l'], ['form', 'f'], ['quote', 'q'], ['action', 'a']];

  for (const [width, height, theme, font] of [[1440, 900, 'light', 16], [900, 900, 'light', 16], [390, 844, 'light', 16], [1440, 900, 'dark', 16],
    [390, 844, 'dark', 16], [390, 844, 'light', 32], [390, 664, 'light', 32], [320, 640, 'light', 32], [1440, 900, 'light', 32]]) {
    const name = `${width}x${height}-${theme}${font > 16 ? '-large' : ''}`;
    await step(name, async () => {
      await open(width, height, theme, font);
      await shot(`${name}-nothing`);
      for (const [kind, id] of KINDS) { await choose(id); await shot(`${name}-${kind}`); }
      await choose('h', 'p');
      await shot(`${name}-two`);
      await choose('h');
      await press(DETAILS);
      await shot(`${name}-heading-open`);
      for (const [kind, id] of KINDS.slice(1)) { await choose(id); await shot(`${name}-${kind}-open`); }
      await choose('h');
      await press(DETAILS);
      await shot(`${name}-heading-shut-again`);
    });
  }
  await step('forced colours', async () => {
    await open(1440, 900, 'light', 16, true);
    for (const id of ['h', 'img']) { await choose(id); await shot(`1440-forced-${id}`); }
    await press(DETAILS);
    await shot('1440-forced-img-open');
  });
  for (const width of [700, 760, 1088, 1700]) await step(`width ${width}`, async () => {
    await open(width, 900);
    await choose('img');
    await shot(`${width}-picture`);
    await choose('h');
    await shot(`${width}-heading`);
  });
  for (const width of [1440, 390]) await step(`faults ${width}`, async () => {
    await open(width, width > 600 ? 900 : 844);
    await choose('h');
    await press(DETAILS);
    await evaluate(`${query('.inspector [name=anchor]')}.focus(); true`);
    await send('Input.insertText', { text: 'two words' });
    await evaluate(`${query('.inspector [name=level]')}.focus(); true`);
    await shot(`${width}-wrong-open`);
    await press(DETAILS);
    await shot(`${width}-wrong-closed`);
    await choose('p');
    await choose('h');
    await shot(`${width}-wrong-back-again`);
    await press('ui-button[aria-label="Go to Link target"] [data-slot=button]');
    await shot(`${width}-wrong-went`);
    // A photo that is being read: the page's decoder is held.
    await open(width, width > 600 ? 900 : 844);
    await choose('img');
    await evaluate(`(async () => {
      HTMLImageElement.prototype.decode = () => new Promise(() => {});
      window.createImageBitmap = () => new Promise(() => {});
      const c = Object.assign(document.createElement('canvas'), { width: 1600, height: 1200 }), g = c.getContext('2d');
      const d = g.createImageData(1600, 1200); for (let i = 0; i < d.data.length; i++) d.data[i] = i % 4 === 3 ? 255 : (i * 2654435761) >>> 24; g.putImageData(d, 0, 0);
      const blob = await new Promise((done) => c.toBlob(done, 'image/png')), files = new DataTransfer();
      files.items.add(new File([blob], 'market.png', { type: 'image/png' }));
      const input = document.querySelector('.inspector input[type=file]');
      input.files = files.files; input.dispatchEvent(new Event('change', { bubbles: true })); return blob.size;
    })()`);
    await wait(1500);
    await shot(`${width}-photo-on-its-way`);
  });
  await step('drag', async () => {
    await open(1440, 900);
    await choose('h');
    await press(DETAILS);
    await evaluate('scrollTo(0, 0); true');
    await shot('1440-drag-before');
    const from = await at('bp-agility [data-block-id=h]'), to = await at('bp-agility [data-block-id=p]');
    await mouse('mouseMoved', from); await mouse('mousePressed', from, 1);
    await mouse('mouseMoved', { x: from.x, y: from.y + 12 }, 1); await mouse('mouseMoved', { x: from.x, y: to.y }, 1);
    await shot('1440-drag-during');
    await mouse('mouseReleased', { x: from.x, y: to.y });
    await wait(900);
    await shot('1440-drag-after');
    await press(DETAILS);
    await shot('1440-drag-details-pressed');
    await evaluate(`${E}.undo(); true`);
    await wait(900);
  });
  await step('add', async () => {
    for (const width of [1440, 390]) {
      await open(width, 844);
      await choose('p');
      await press('.inspector [data-slot=agility-panel-add] button');
      await shot(`${width}-add-closed`);
      await key('Escape', 'Escape');
      await press(DETAILS);
      await press('.inspector [data-slot=agility-panel-add] button');
      await shot(`${width}-add-open`);
      await key('Escape', 'Escape');
    }
  });
  await step('layout', async () => {
    await open(1440, 900);
    await choose('h');
    await press(button('Layout'));
    await shot('1440-layout-pressed');
    await press(DETAILS);
    await shot('1440-layout-shut');
  });
  await step('long address', async () => {
    await open(1440, 900);
    await choose('a');
    const long = 'https://market.example/' + 'saturday-by-the-harbour/'.repeat(9) + 'END';
    await evaluate(`${E}.apply({ op: 'patch-block', id: 'a', set: { href: '${long}' } }); true`);
    await wait(900);
    await choose('a');
    await shot('1440-long-address');
    await evaluate(`(() => { const box = ${query('.inspector [name=href]')}; box.focus(); box.setSelectionRange(box.value.length, box.value.length); return true; })()`);
    await key('End', 'End');
    await shot('1440-long-address-end');
    console.log('ADDRESS', JSON.stringify(await evaluate(`(({ scrollLeft, scrollWidth, clientWidth, scrollHeight, clientHeight }) => ({ scrollLeft, scrollWidth, clientWidth, scrollHeight, clientHeight }))(${query('.inspector [name=href]')})`)));
  });
  await step('tabs', async () => {
    for (const width of [1440, 390]) for (const opened of [false, true]) {
      await open(width, 844);
      await choose('h');
      if (opened) { await press(DETAILS); await evaluate(`${E}.focusBlock('h'); true`); }
      const names = [];
      for (let i = 0; i < 14; i++) {
        await key('Tab', 'Tab');
        names.push(await evaluate(`(() => { const a = document.activeElement; return a.getAttribute('aria-label') || a.textContent.trim().slice(0, 30) || a.localName; })()`));
      }
      console.log('TABS', width, opened ? 'open' : 'closed', names.join(' > '));
    }
  });
});
