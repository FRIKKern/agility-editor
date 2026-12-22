// Save through the standalone editor. Compare actual reader positions as well as DOM order:
// the old Compact frame had the right DOM but put the quote below paragraph two.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { mailCopyIn } from '../test-support/mail-frame.mjs';
import { findChrome } from './lib/chrome.mjs';
import { startPage } from './lib/start-page.mjs';

const blocks = [
  { id: 'title', type: 'heading', level: 1, heading: 'A day at the river' },
  { id: 'p1', type: 'paragraph', text: 'We arrived early.' },
  { id: 'p2', type: 'paragraph', text: 'That third Tuesday' },
  { id: 'quote', type: 'quote', text: 'Remember the river.', attribution: '' },
  { id: 'photo', type: 'figure', src: '/media/start-shape.png', alt: 'A boat' },
].map((b, i) => ({ ...b, wide: [i + 1, 5, i + 2, 21], compact: [i + 1, 1, i + 2, 9] }));
const order = ['title', 'p1', 'quote', 'p2', 'photo'];
const editor = query('bp-agility');
const ready = `${editor}?.readOnly === false && !!${editor}.section`;
const canvas = '[data-slot=agility-canvas]';
const quote = query(canvas + ' [data-block-id=quote]');
const second = query(canvas + ' [data-block-id=p2]');
const saved = `fetch('/api/draft', { cache: 'no-store' }).then(r => r.json()).then(d => ({
  order: d.section.blocks.map(b => b.id), rev: d.rev, editor: ${editor}.rev, error: ${query('#draft-error')}.textContent
}))`;

async function pickFrame({ click, evaluate }, width, id) {
  const picker = `[data-slot=agility-viewport-bar] ui-segmented-control-item[value="${width}"]`;
  await evaluate(`${query(picker)}.scrollIntoView({ block: 'nearest', behavior: 'instant' })`);
  await click(picker);
  const selected = query(`${canvas}[data-viewport="${width}"]:not([hidden])`);
  await until(() => evaluate(`!!${selected}`), Boolean);
  equal(await evaluate(`${editor}.frame`), width === 1440 ? 'wide' : 'compact');
  await evaluate('document.fonts.ready.then(() => new Promise(requestAnimationFrame))');
  ok(await evaluate(`${editor}.focusBlock(${JSON.stringify(id)})`));
  await until(() => evaluate(`${query('[data-slot=agility-place-status]')}?.textContent`),
    words => words === 'Moves the block in the article.');
  equal(await evaluate('document.activeElement?.dataset.blockId'), id, 'focus before moving');
}

async function readerOrder({ evaluate, view }, width) {
  await view(width, 'light');
  return evaluate(`(async () => {
    await document.fonts.ready;
    const nodes = [...document.querySelectorAll('[data-article] [data-block]')];
    const box = n => n.getBoundingClientRect();
    return { dom: nodes.map(n => n.dataset.block), visual: nodes.sort((a,b) =>
      box(a).top - box(b).top || box(a).left - box(b).left).map(n => n.dataset.block) };
  })()`);
}

async function drag({ evaluate, send }) {
  const { x, y, end, hit } = await evaluate(`(async () => {
    const node = ${quote};
    node.scrollIntoView({ block: 'center', behavior: 'instant' });
    await new Promise(requestAnimationFrame);
    const from = node.getBoundingClientRect(), to = ${second}.getBoundingClientRect();
    const x = from.left + from.width / 3, y = from.top + from.height / 2;
    const target = document.elementFromPoint(x, y);
    return { x, y, end: to.top + to.height / 2, hit: node.contains(target) && !target.closest('[data-resize]') };
  })()`);
  ok(hit, 'the press reaches the quote body');
  const mouse = (type, y, buttons) => send('Input.dispatchMouseEvent', {
    type, x, y, button: 'left', buttons, clickCount: 1,
  });
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await mouse('mousePressed', y, 1);
  try {
    await mouse('mouseMoved', y - 8, 1);
    await mouse('mouseMoved', end, 1);
    // Pointerup commits the painted slot. Wait for the outline on paragraph two before releasing.
    await until(() => evaluate(`(() => {
      const ghost = ${query(canvas + ' [data-slot=agility-ghost]')};
      return ghost && ghost.getBoundingClientRect().top - ${second}.getBoundingClientRect().top;
    })()`), dy => typeof dy === 'number' && Math.abs(dy) <= 1);
  } finally { await mouse('mouseReleased', end, 0); }
}

test('a quote moved up with Alt or drag stays above paragraph two at 1440, 768, 390, in Email and Terminal',
  { timeout: 180000, skip: !findChrome() }, async t => {
    const tab = await lookTab(t, blocks);
    const { seed, open, view, key, evaluate, choose } = tab;
    const methods = ['Wide keys', 'Wide drag', 'Compact keys', 'Compact drag'];
    for (const method of methods) await t.test(method, async () => {
      if (method !== 'Wide keys') await seed(blocks);
      // Give the inspector its own column so the sheet cannot scroll the target during the gesture.
      await view(1920, 'light', 1300);
      await open('/?case=' + encodeURIComponent(method), ready, 'light');
      await pickFrame(tab, method.startsWith('Wide') ? 1440 : 430, 'quote');
      if (method.endsWith('keys')) await key('ArrowUp', 'ArrowUp', 1);
      else await drag(tab);
      deepEqual(await evaluate(`${editor}.section.blocks.map(b => b.id)`), order, method + ' document order');
      await until(() => evaluate(saved), d => d?.order.join() === order.join() && String(d.rev) === d.editor);
      equal(await evaluate('document.activeElement?.dataset.blockId'), 'quote', method);
      await choose('email');
      const email = await until(() => evaluate(`(async () => {
        const doc = await ${mailCopyIn()};
        return doc && [...doc.querySelectorAll('td[data-block-id]')].map(n => n.dataset.blockId);
      })()`), ids => ids?.length === order.length);
      deepEqual(email, order, method);
      await choose('tui');
      const text = await until(() => evaluate(`${query('#tui-preview pre')}?.textContent`),
        value => value?.includes('That third Tuesday'));
      const at = text.indexOf('Remember the river.');
      ok(at >= 0 && at < text.indexOf('That third Tuesday'), method);
      await open('/live', `!!${query('[data-block=photo]')}`, 'light');
      for (const reader of [1440, 768, 390]) {
        const result = await readerOrder(tab, reader);
        deepEqual(result, { dom: order, visual: order }, method + ' at ' + reader);
      }
    });
  });

test('a Compact picture resized into the action follows a Wide move at 390px', {
  timeout: 90000, skip: !findChrome(),
}, async t => {
  const page = startPage(), { wide, compact } = page.layout.frames;
  const tab = await lookTab(t, page.blocks.map(b => ({
    ...b, wide: wide.places[b.id].area, compact: compact.places[b.id].area,
  })));
  const { view, open, key, evaluate } = tab;
  await view(1920, 'light', 1300);
  await open('/', ready, 'light');
  await pickFrame(tab, 430, 'img');
  const before = await evaluate(`${editor}.rev`);
  await key('ArrowDown', 'ArrowDown', 9);
  await until(() => evaluate(`${ready} && ${editor}.rev`), rev => !!rev && rev !== before);
  deepEqual(await evaluate(`${editor}.section.layout.frames.compact.places.img.area`), [6, 1, 13, 9]);
  await pickFrame(tab, 1440, 'img');
  await key('ArrowDown', 'ArrowDown', 1);
  const expected = ['h1', 'p1', 'a1', 'img'];
  await until(() => evaluate(saved), d => d?.order.join() === expected.join() && String(d.rev) === d.editor);
  equal(await evaluate(`${query('[data-slot=agility-compact-order]')} === null`), true);
  await open('/live', `!!${query('[data-block=img]')}`, 'light');
  deepEqual(await readerOrder(tab, 390), { dom: expected, visual: expected });
});
