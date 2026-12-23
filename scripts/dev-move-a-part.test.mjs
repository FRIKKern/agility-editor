// An author chooses a heading and its text and moves them as one, with a real mouse and real keys. The words are
// measured where a reader meets them: the live page at 1440 and 390. AGILITY_PART_SHOTS=<folder> keeps pictures.
import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const SHOTS = process.env.AGILITY_PART_SHOTS;
const words = 'The water comes from the harbour and is warmed by the old engine before it reaches the pool. ';
const blocks = [
  { id: 'title', type: 'heading', level: 1, heading: 'A year at the bathhouse' },
  { id: 'intro', type: 'paragraph', text: words.repeat(3) },
  { id: 'boat', type: 'figure', src: '/media/start-shape.png', alt: 'A boat by the pier' },
  { id: 'towels', type: 'list', items: ['Bring a towel', 'Bring soap', 'Leave your shoes'] },
  { id: 'warm', type: 'heading', level: 2, heading: 'Warm water from the harbour' },
  { id: 'w1', type: 'paragraph', text: words.repeat(2) },
  { id: 'w2', type: 'paragraph', text: words },
  { id: 'signup', type: 'form', kind: 'questionnaire', title: 'Join us', intro: 'Tell us if you can come.' },
  { id: 'last', type: 'paragraph', text: 'The doors close at nine.' },
].map((b, i) => ({ ...b, wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const PART = ['warm', 'w1', 'w2', 'signup'], ALT = 1, SHIFT = 8;
const editor = query('bp-agility'), canvas = '[data-slot=agility-canvas]';
const ready = `${editor}?.readOnly === false && !!${editor}.section`;
const node = id => query(`${canvas} [data-block-id=${id}]`);
const note = `${query('[data-slot=agility-key-note]')}?.textContent`;

/** Where the part ends up when it passes `presses` blocks upwards. */
function passed(presses) {
  const ids = blocks.map(b => b.id), at = Math.max(0, ids.indexOf(PART[0]) - presses);
  const others = ids.filter(id => !PART.includes(id));
  return [...others.slice(0, at), ...PART, ...others.slice(at)];
}

async function start(t, page = blocks) {
  const tab = await lookTab(t, page);
  const { view, open, evaluate, send } = tab;
  const shot = async (name) => {
    if (!SHOTS) return;
    await mkdir(SHOTS, { recursive: true });
    const { data } = await send('Page.captureScreenshot', { format: 'jpeg', quality: 60 });
    await writeFile(join(SHOTS, `${name}.jpg`), Buffer.from(data, 'base64'));
  };
  const click = async (id, modifiers = 0) => {
    const at = await evaluate(`(async () => {
      ${node(id)}.scrollIntoView({ block: 'center', behavior: 'instant' });
      await new Promise(requestAnimationFrame);
      const r = ${node(id)}.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + Math.min(12, r.height / 2) };
    })()`);
    const press = (type, buttons) => send('Input.dispatchMouseEvent',
      { type, ...at, modifiers, buttons, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at, modifiers });
    await press('mousePressed', 1);
    await press('mouseReleased', 0);
  };
  // Give the inspector its own column, so its sheet can't scroll the page during a click.
  await view(1920, 'light', 1300);
  const fresh = async (name) => {
    await tab.seed(page);
    await open('/?case=' + name, ready, 'light');
    await evaluate('document.fonts.ready.then(() => true)');
  };
  const settled = () => until(() => evaluate(`fetch('/api/draft', { cache: 'no-store' }).then(r => r.json())
    .then(d => ${ready} && String(d.rev) === ${editor}.rev && d.section.blocks.map(b => b.id))`), Boolean);

  /** What a reader sees: the order down the page, and every pair of blocks whose words or pictures meet. */
  const live = async (width, name) => {
    await view(width, 'light', 1300);
    await open('/live', `!!${query('[data-block=last]')}`, 'light');
    await evaluate(`Promise.all([...document.images].map(i => i.decode())).then(() => document.fonts.ready)
      .then(() => new Promise(requestAnimationFrame)).then(() => true)`);
    await shot(`${name}-live-${width}`);
    return evaluate(`(() => {
      const boxes = [...document.querySelectorAll('[data-article] [data-block]')].map(n => {
        // A picture carries its own block id on the live page, so look at the block itself too.
        const parts = [n, ...n.querySelectorAll('*')].filter(e => e.matches('img, button'))
          .map(e => e.getBoundingClientRect());
        const walk = document.createTreeWalker(n, 4);
        while (walk.nextNode()) {
          const range = document.createRange();
          range.selectNodeContents(walk.currentNode);
          if (walk.currentNode.data.trim()) parts.push(...range.getClientRects());
        }
        return { id: n.dataset.block, top: n.getBoundingClientRect().top, parts };
      });
      const meet = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1
        && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
      return {
        covered: boxes.flatMap((a, i) => boxes.slice(i + 1)
          .filter(b => a.parts.some(p => b.parts.some(q => meet(p, q)))).map(b => a.id + '/' + b.id)),
        order: boxes.sort((a, b) => a.top - b.top).map(b => b.id),
      };
    })()`);
  };
  const back = async (name) => { await view(1920, 'light', 1300); await fresh(name); };
  return { ...tab, shot, click, fresh, settled, live, back };
}

test('the measuring itself sees a heading that is hidden behind a picture', {
  timeout: 90000, skip: !findChrome(),
}, async t => {
  const boat = blocks.find(b => b.id === 'boat');
  const { live } = await start(t, blocks.map(b => b.id === 'warm' ? { ...b, wide: boat.wide } : b));
  deepEqual((await live(1440, 'hidden')).covered, ['boat/warm']);
  deepEqual((await live(390, 'hidden')).covered, []);
});

test('a chosen part goes past one block a press, and readers never see words on words', {
  timeout: 240000, skip: !findChrome(),
}, async t => {
  const { click, key, evaluate, shot, settled, live, back } = await start(t);
  const seen = [];
  for (const presses of [1, 2, 7]) {
    await back('part-' + presses);
    await click(PART[0]);
    for (const id of PART.slice(1)) await click(id, SHIFT);
    deepEqual(await evaluate(`${editor}.selected`), PART);
    for (let i = 0; i < presses; i++) { await key('ArrowUp', 'ArrowUp', ALT); await settled(); }
    const said = await evaluate(note);
    await shot(`moved-${presses}-editor`);
    const name = 'moved-' + presses;
    const row = { presses, said, wide: await live(1440, name), phone: await live(390, name) };
    seen.push(row);
    t.diagnostic(JSON.stringify(row));
  }
  for (const { presses, said, wide, phone } of seen) await t.test(presses + ' presses', () => {
    const want = { covered: [], order: passed(presses) };
    deepEqual(wide, want, presses + ' at 1440');
    deepEqual(phone, want, presses + ' at 390');
    if (presses < 7) match(said, /^Moved Heading “Warm water from the harbour” and 3 more blocks\. Blocks \d to \d of/);
    else match(said, /is already the first block, so the selected blocks stay/);
  });
});

test('Shift+Down chooses the next block on the page, and one Undo takes the move back', {
  timeout: 120000, skip: !findChrome(),
}, async t => {
  const { click, key, evaluate, shot, fresh, settled, live, back, send, closeText } = await start(t);
  await fresh('choose');
  await click(PART[0]);
  await closeText();
  await key('ArrowDown', 'ArrowDown', SHIFT);
  const one = { ids: await evaluate(`${editor}.selected`), note: await evaluate(note) };
  await shot('chosen-editor');
  const page = await live(1440, 'chosen');
  t.diagnostic(JSON.stringify({ one, page }));
  deepEqual(page, { covered: [], order: blocks.map(b => b.id) });
  deepEqual(one, { ids: PART.slice(0, 2), note: '2 blocks selected. Alt+Up or Alt+Down moves them together.' });

  await back('undo');
  await click(PART[0]);
  await closeText();
  for (let i = 1; i < PART.length; i++) await key('ArrowDown', 'ArrowDown', SHIFT);
  deepEqual(await evaluate(`${editor}.selected`), PART);
  ok(await evaluate(`(() => { const r = document.activeElement.getBoundingClientRect();
    return document.activeElement.dataset.blockId === 'signup' && r.top >= 0 && r.top < innerHeight; })()`),
  'the last chosen block has focus, inside the window');
  // Held down: both presses belong to one move.
  const hold = (type, name, modifiers) => send('Input.dispatchKeyEvent', { type, key: name, code: name, modifiers });
  await hold('rawKeyDown', 'Alt', ALT);
  for (let i = 0; i < 2; i++) {
    await hold('rawKeyDown', 'ArrowUp', ALT);
    await hold('keyUp', 'ArrowUp', ALT);
  }
  await hold('keyUp', 'Alt', 0);
  const reads = want => until(settled, now => now?.join() === want.join());
  await reads(passed(2));
  await key('z', 'KeyZ', 2);
  await reads(blocks.map(b => b.id));
  equal(await evaluate(note), 'Undid: moved Heading “Warm water from the harbour” and 3 more blocks.');
  await key('z', 'KeyZ', 2 | SHIFT);
  await reads(passed(2));
  await key('Escape');
  deepEqual(await evaluate(`${editor}.selected`), [PART[0]]);
  equal(await evaluate(note), 'Only Heading “Warm water from the harbour” is selected now.');
});
