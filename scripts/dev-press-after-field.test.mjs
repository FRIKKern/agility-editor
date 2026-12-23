// In Chrome, with a real mouse: words are written in a field of the panel, and then a text on the canvas is pressed,
// as authors do all the time. The button goes down and comes up, and nothing else is made up. The words go in the page,
// the pressed text opens, and the next letters are in it. A drag that begins so moves its block.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { freePort } from '../test-support/chrome-env.mjs';
import { field, OPEN_DETAILS } from '../test-support/details.mjs';
import { EDITOR } from '../test-support/dev-editor-tab.mjs';
import { author, CTRL, ONE, TITLE, TWO } from '../test-support/text-owner-author.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';
import { START_IMAGE } from './lib/start-page.mjs';

const PANEL = '[data-slot=agility-block-inspector]', HREF = 'https://example.org/';
const blocks = () => [{ id: 'h1', type: 'heading', level: 1, heading: TITLE },
  { id: 'p1', type: 'paragraph', text: ONE }, { id: 'p2', type: 'paragraph', text: TWO },
  { id: 'photo', type: 'figure', src: START_IMAGE, alt: 'A dark shape' },
  { id: 'go', type: 'action', label: 'Read on', href: HREF }];

/** @typedef {import('../test-support/text-owner-author.mjs').Author} Author */
/** What is written, and how it is stored. @type {Record<string, { id: string, write: (a: Author) => Promise<void>,
 *   stored: (section: any) => unknown, want: unknown, named?: RegExp }>} `named`: a drag past the block takes the
 *   number's place, and the page says so. */
const FIELDS = {
  'a picture’s alt text': { id: 'photo', want: 'A dark shape on sand', async write(a) {
    await field(a, `${PANEL} [name=alt]`);
    await a.type(' on sand');
  }, stored: (section) => section.blocks.find((/** @type {any} */ { id }) => id === 'photo').alt },
  'a button’s link': { id: 'go', want: `${HREF}more`, async write(a) {
    await field(a, `${PANEL} [name=href]`);
    await a.type('more');
  }, stored: (section) => section.blocks.find((/** @type {any} */ { id }) => id === 'go').href },
  'the heading’s own link target': { id: 'h1', want: 'lamps', async write(a) {
    await field(a, `${PANEL} [name=anchor]`);
    await a.type('lamps');
  }, stored: (section) => section.blocks.find((/** @type {any} */ { id }) => id === 'h1').anchor },
  'a number under Layout': { id: 'p1', want: 9, named: /are gone: Column span 9/, async write(a) {
    // How Layout is opened isn't what is measured here.
    await a.evaluate(`${OPEN_DETAILS}; (() => {
      const button = document.querySelector('[data-slot=agility-place-toggle] [data-slot=button]');
      if (button.getAttribute('aria-expanded') !== 'true') button.click();
    })()`);
    await field(a, '[data-slot=agility-place-inspector] input[name=colSpan]');
    await a.press('a', CTRL);
    await a.type('9');
  }, stored: ({ layout: { frames } }) => frames.wide.places.p1.area[3] - frames.wide.places.p1.area[1] },
};
const at = (/** @type {string} */ find) => `(() => { const r = ${find}.getBoundingClientRect();
  return { x: r.left + Math.min(r.width / 2, 30), y: r.top + r.height / 2 }; })()`;

/** @param {Author} a */
const mouse = (a) => (/** @type {string} */ type, /** @type {{ x: number, y: number }} */ { x, y }, held = false) =>
  a.send('Input.dispatchMouseEvent', { type, x, y, clickCount: type === 'mouseMoved' ? 0 : 1,
    button: held || type !== 'mouseMoved' ? 'left' : 'none', buttons: held ? 1 : 0 });

/** @param {Author} a */
async function pressHeading(a) {
  const move = mouse(a), spot = await a.evaluate(at(a.block('h1')));
  await move('mouseMoved', { ...spot, x: spot.x + 1 });
  await move('mouseMoved', spot);
  await move('mousePressed', spot, true);
  await sleep(90); // as a hand does
  await move('mouseReleased', spot);
  await sleep(250);
  await a.type('xy');
}

/** Takes the second paragraph by its handle to above the first. @param {Author} a */
async function drag(a) {
  const move = mouse(a), over = await a.evaluate(at(a.block('p2')));
  await move('mouseMoved', { ...over, x: over.x + 1 });
  await move('mouseMoved', over);
  const from = await a.evaluate(at(`document.querySelector('[data-grip]')`));
  const to = { x: from.x, y: await a.evaluate(`${a.block('p1')}.getBoundingClientRect().top + 4`) };
  await move('mouseMoved', from);
  await move('mousePressed', from, true);
  await sleep(90);
  await move('mouseMoved', { x: from.x, y: from.y - 12 }, true);
  await move('mouseMoved', to, true);
  await sleep(300);
  await move('mouseMoved', { ...to, x: to.x + 1 }, true);
  await sleep(100);
  await move('mouseReleased', to);
}

const options = { skip: !findChrome(), timeout: 240000 };
for (const [name, { id, write, stored, want, named }] of Object.entries(FIELDS)) {
  test(`${name}, and then a press`, options, async (t) => {
    const port = await freePort();
    assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
    /** @type {Record<string, unknown>} */ const found = {};
    /** @type {Record<string, unknown>} */ const right = {};
    for (const how of ['heading', 'drag']) {
      const a = await author(port, 'page', { blocks: blocks() });
      try {
        await a.evaluate(`window.clicks = 0; addEventListener('click', () => { window.clicks++; }, true);
          ${EDITOR}.focusBlock('${id}')`);
        await a.react(200);
        await write(a);
        // Opened fields and a sheet may have moved the page.
        await a.evaluate(`${a.block('h1')}.scrollIntoView({ block: 'nearest', behavior: 'instant' });
          window.clicks = 0`);
        await a.react(200);
        if (how === 'heading') {
          await pressHeading(a);
          const opened = await a.writing(), clicks = await a.evaluate('window.clicks');
          if (opened) await a.press('Escape');
          await a.rest();
          const section = await a.server.stored(), title = section.blocks[0].heading;
          found.heading = { opened, letters: title.includes('xy') && title.replace('xy', '') === TITLE,
            field: stored(section) };
          right.heading = { opened: true, letters: true, field: want };
          t.diagnostic(`heading: ${JSON.stringify({ ...found.heading, title, clicks, said: await a.hears() })}`);
        } else {
          await drag(a);
          await a.rest();
          const section = await a.server.stored(), order = section.blocks.map((/** @type {any} */ each) => each.id);
          const said = await a.hears(), well = named ? named.test(said) || said : stored(section);
          found.drag = { order: order.slice(0, 3), field: well };
          right.drag = { order: ['h1', 'p2', 'p1'], field: named ? true : want };
          t.diagnostic(`drag: ${JSON.stringify({ ...found.drag, stored: stored(section), said })}`);
        }
      } finally { await a.close(); }
    }
    assert.deepEqual(found, right);
  });
}
