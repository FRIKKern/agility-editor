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
const LONG = Array.from({ length: 14 }, (_, i) => i % 4
  ? { id: 'b' + i, type: 'paragraph', text: words.repeat(1 + i % 3) }
  : { id: 'b' + i, type: 'heading', level: i ? 2 : 1, heading: i ? 'Part ' + i / 4 : 'A year at the bathhouse' })
  .map((b, i) => ({ ...b, wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const editor = query('bp-agility'), canvas = '[data-slot=agility-canvas]';
const node = id => query(`${canvas} [data-block-id=${id}]`);

for (const width of [1440, 390]) for (const theme of ['light', 'dark']) {
  test(`${width} ${theme}`, { timeout: 150000 }, async t => {
    await mkdir(SHOTS, { recursive: true });
    const tab = await lookTab(t, START), { view, open, evaluate, send, key } = tab;
    const shot = async name => {
      await pause(250);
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
    const click = async id => {
      const at = await evaluate(`(() => { const r = ${node(id)}.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
      for (const type of ['mousePressed', 'mouseReleased'])
        await send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
      await pause(200);
    };
    const away = () => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 3, y: 3 });
    const where = async (name, id) => t.diagnostic(name + ' ' + JSON.stringify(await evaluate(`(() => {
      const r = ${node(id)}.getBoundingClientRect(), bar = ${query('[data-slot=agility-bar]')}.getBoundingClientRect();
      const sheet = ${query('.inspector')}.getBoundingClientRect();
      const n = ${query('[data-slot=agility-key-note]')}, q = n?.getBoundingClientRect();
      return { scroll: Math.round(scrollY), block: [r.top, r.bottom].map(Math.round), bar: [bar.top, bar.bottom].map(Math.round),
        sheet: Math.round(sheet.top), window: innerHeight, note: n?.textContent, at: q && [q.top, q.bottom].map(Math.round) };
    })()`)));
    await view(width, theme, width === 390 ? 844 : 900);
    await fresh(START, 'rest');
    await shot('1-rest');
    await click('p1');
    await shot('2-one-near');
    await away();
    await shot('3-one');
    await where('one', 'p1');
    await click('img');
    await shot('4-picture');
    await fresh(START, 'two');
    await evaluate(`${editor}.focusBlock('h1')`);
    await key('ArrowDown', 'ArrowDown', 8);
    await shot('5-two');
    await where('two', 'h1');
    await key('ArrowDown', 'ArrowDown', 1);
    await saved();
    await shot('6-moved');
    await where('moved', 'h1');
    await fresh(LONG, 'long');
    await evaluate(`${node('b5')}.scrollIntoView({ block: 'center' }); true`);
    await click('b5');
    await away();
    await where('long, chosen', 'b5');
    await shot('7-long-one');
    for (let i = 0; i < 4; i++) {
      await key('ArrowDown', 'ArrowDown', 1);
      await saved();
      await pause(150);
      await where('long, down ' + (i + 1), 'b5');
    }
    await shot('8-long-moved');
  });
}
