// LAB: pictures and numbers of the mark round what is chosen, the note and the scrolling after a move.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { startPage } from './lib/start-page.mjs';

const SHOTS = 'shots', page = startPage(), { wide, compact } = page.layout.frames;
const START = page.blocks.map(b => ({ ...b, wide: wide.places[b.id].area, compact: compact.places[b.id].area }));
const words = 'The water comes from the harbour and is warmed by the old engine before it reaches the pool. ';
const part = i => i % 4 ? { id: 'b' + i, type: 'paragraph', text: words.repeat(1 + i % 3) }
  : { id: 'b' + i, type: 'heading', level: i ? 2 : 1, heading: i ? 'Warm water from the harbour and the old engine'
    : 'A year at the bathhouse' };
const LONG = Array.from({ length: 14 }, (_, i) => part(i))
  .map((b, i) => ({ ...b, wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const COLUMNS = LONG.slice(0, 5).map((b, i) => ({ ...b, wide: i && i < 4 ? [2, 1 + (i - 1) * 8, 3, 1 + i * 8]
  : [i ? 3 : 1, 1, i ? 4 : 2, 25] }));
const editor = query('bp-agility'), canvas = '[data-slot=agility-canvas]';
const node = id => query(`${canvas} [data-block-id=${id}]`);

for (const width of [1440, 390]) for (const theme of ['light', 'dark']) {
  test(`${width} ${theme}`, { timeout: 220000 }, async t => {
    await mkdir(SHOTS, { recursive: true });
    const tab = await lookTab(t, START), { view, open, evaluate, send, key } = tab;
    const shot = async name => {
      await pause(200);
      const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
      await writeFile(join(SHOTS, `${width}-${theme}-${name}.jpg`), Buffer.from(data, 'base64'));
    };
    const fresh = async (blocks, name) => {
      await tab.seed(blocks);
      await open('/?case=' + name, `${editor}?.readOnly === false && !!${editor}.section`, theme);
      await evaluate('Promise.all([...document.images].map(i => i.decode().catch(() => {}))).then(() => true)');
      await pause(300);
    };
    const saved = () => until(() => evaluate(`fetch('/api/draft', { cache: 'no-store' }).then(r => r.json())
      .then(d => ${editor}.readOnly === false && String(d.rev) === ${editor}.rev)`), Boolean);
    const mouse = (type, at, buttons = 0) => send('Input.dispatchMouseEvent',
      { type, ...at, buttons, ...(type === 'mouseMoved' ? {} : { button: 'left', clickCount: 1 }) });
    const middle = id => evaluate(`(() => { const r = ${node(id)}.getBoundingClientRect();
      return { x: r.left + r.width / 3, y: r.top + Math.min(r.height / 2, 60) }; })()`);
    const click = async (id, modifiers = 0) => {
      const at = { ...await middle(id), modifiers };
      await mouse('mouseMoved', at);
      await mouse('mousePressed', at, 1);
      await mouse('mouseReleased', at);
      await pause(200);
    };
    const away = () => mouse('mouseMoved', { x: 3, y: 3 });
    const where = async (name, id) => t.diagnostic(name + ' ' + JSON.stringify(await evaluate(`(() => {
      const round = r => r && [r.top, r.bottom].map(Math.round), box = s => round(document.querySelector(s)?.getBoundingClientRect());
      return { scroll: Math.round(scrollY), block: round(${node(id)}.getBoundingClientRect()),
        canvas: box('${canvas}'), bar: box('[data-slot=agility-bar]'), panel: box('.inspector'), window: innerHeight,
        note: document.querySelector('[data-slot=agility-key-note]')?.textContent, at: box('[data-slot=agility-key-note]') };
    })()`)));
    await view(width, theme, width === 390 ? 844 : 900);
    await fresh(START, 'rest');
    await shot('01-rest');
    await click('p1');
    await shot('02-one-mouse-near');
    await away();
    await shot('03-one-mouse-away');
    await where('one', 'p1');
    const media = (...features) => send('Emulation.setEmulatedMedia', { features:
      [{ name: 'prefers-color-scheme', value: theme }, ...features] });
    await media({ name: 'hover', value: 'none' });
    await shot('03-one-touch');
    await media({ name: 'forced-colors', value: 'active' });
    await shot('15-forced-one');
    await media({ name: 'hover', value: 'hover' });
    await click('img');
    await shot('04-picture');
    await fresh(START, 'keys');
    await evaluate(`${editor}.focusBlock('h1')`);
    await key('ArrowDown', 'ArrowDown');
    await away();
    await shot('05-one-keyboard');
    await key('ArrowUp', 'ArrowUp');
    await key('ArrowDown', 'ArrowDown', 8);
    await shot('06-two-keyboard');
    await media({ name: 'forced-colors', value: 'active' });
    await shot('16-forced-two-keyboard');
    await media({ name: 'hover', value: 'hover' });
    await key('ArrowDown', 'ArrowDown', 1);
    await saved();
    await shot('07-moved-keyboard');
    await where('moved', 'h1');
    if (width === 1440) {
      await fresh(COLUMNS, 'columns');
      await click('b1');
      await click('b3', 8);
      await away();
      await shot('08-first-and-third');
      await click('b2', 8);
      await away();
      await shot('09-whole-row');
    }
    await fresh(LONG, 'long');
    await evaluate(`${node('b5')}.scrollIntoView({ block: 'center' }); true`);
    await click('b4');
    await click('b5', 8);
    await away();
    await shot('10-long-two-mouse');
    await where('long, before the drag', 'b4');
    const from = await middle('b5'), to = await middle('b6');
    await mouse('mouseMoved', from);
    await mouse('mousePressed', from, 1);
    await mouse('mouseMoved', { x: from.x, y: from.y + 12 }, 1);
    await mouse('mouseMoved', { x: from.x, y: to.y }, 1);
    await shot('11-dragging');
    await where('long, dragging', 'b4');
    await mouse('mouseReleased', { x: from.x, y: to.y });
    await saved();
    await shot('12-dropped');
    await where('long, dropped', 'b4');
    for (let i = 0; i < 3; i++) {
      await key('ArrowUp', 'ArrowUp', 1);
      await saved();
      await pause(150);
      await where('long, up ' + (i + 1), 'b4');
    }
    await shot('13-long-moved-keys');
    await fresh(START, 'writing');
    await click('p1');
    await key('Enter', 'Enter');
    await shot('14-writing');
    await fresh(START, 'refused');
    await evaluate(`(() => { const real = window.fetch; window.fetch = (url, init) => init?.method && init.method !== 'GET'
      ? Promise.resolve(new Response('{"error":"The server said no."}', { status: 500 })) : real(url, init); return true; })()`);
    await evaluate(`${editor}.focusBlock('p1')`);
    await key('ArrowDown', 'ArrowDown', 1);
    await pause(1500);
    await away();
    await shot('17-refused-save');
    if (width === 1440) {
      await view(900, theme, 900);
      await fresh(START, 'rest900');
      await shot('01-rest-at-900');
      await click('p1');
      await away();
      await shot('03-one-at-900');
    }
  });
}
