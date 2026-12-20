// Save through the standalone editor. Compare actual reader positions as well as DOM order:
// the old Compact frame had the right DOM but put the quote below paragraph two.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { mailCopyIn } from '../test-support/mail-frame.mjs';
import { findChrome } from './lib/chrome.mjs';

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
const saved = `fetch('/api/draft').then(r => r.json()).then(d => d.section.blocks.map(b => b.id))`;

async function drag({ evaluate, send }) {
  const { x, y, end } = await evaluate(`(async () => {
    await document.fonts.ready;
    const quote = document.querySelector('bp-agility [data-block-id=quote]');
    quote.scrollIntoView({ block: 'center', behavior: 'instant' });
    await new Promise(requestAnimationFrame);
    const from = quote.getBoundingClientRect();
    const to = document.querySelector('bp-agility [data-block-id=p2]').getBoundingClientRect();
    return { x: from.left + from.width / 2, y: from.top + from.height / 2, end: to.top + to.height / 2 };
  })()`);
  const mouse = (type, y, buttons) => send('Input.dispatchMouseEvent', {
    type, x, y, button: 'left', buttons, clickCount: 1,
  });
  await mouse('mousePressed', y, 1);
  await mouse('mouseMoved', end, 1);
  await mouse('mouseReleased', end, 0);
}

test('a quote moved up with Alt or drag stays above paragraph two at 1440, 768, 390, in Email and Terminal',
  { timeout: 180000, skip: !findChrome() }, async t => {
    const tab = await lookTab(t, blocks);
    const { seed, open, view, click, key, evaluate, choose } = tab;
    for (const method of ['Wide keys', 'Wide drag', 'Compact keys', 'Compact drag']) {
      if (method !== 'Wide keys') await seed(blocks);
      await view(1600, 'light', 1300);
      await open('/', ready, 'light');
      const width = method.startsWith('Wide') ? 1440 : 430;
      await click(`[data-slot=agility-viewport-bar] ui-segmented-control-item[value="${width}"]`);
      await until(() => evaluate(`!!document.querySelector('[data-viewport="${width}"]:not([hidden])')`), Boolean);
      equal(await evaluate(`${editor}.frame`), width === 1440 ? 'wide' : 'compact');
      ok(await evaluate(`${editor}.focusBlock('quote')`));
      await until(() => evaluate(`${query('[data-slot=agility-place-status]')}?.textContent`),
        words => words === 'Moves the block in the article.');
      if (method.endsWith('keys')) await key('ArrowUp', 'ArrowUp', 1);
      else await drag(tab);
      await until(() => evaluate(saved), ids => ids?.join() === order.join());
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
        await view(reader, 'light');
        const result = await evaluate(`(async () => {
          await document.fonts.ready;
          const nodes = [...document.querySelectorAll('[data-article] [data-block]')];
          const top = n => n.getBoundingClientRect().top;
          return { dom: nodes.map(n => n.dataset.block), visual: nodes.sort((a,b) => top(a)-top(b))
            .map(n => n.dataset.block) };
        })()`);
        deepEqual(result, { dom: order, visual: order }, method + ' at ' + reader);
      }
    }
  });
