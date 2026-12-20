// M1, criterion 1: the canonical page draft (createM1Page: heading, paragraph, figure, action) is editable through
// the standalone page, pins only. In headless Chrome against the dev server:
// - Wide (1280): a drag moves the heading, then the block inspector edits all four blocks (heading words and level,
//   paragraph text, figure alt and caption, action label and address). Compact's pinned frame stays byte for byte as
//   it was before every wide edit: nothing derives it again.
// - Each edit is saved (GET /api/draft), shows on /live, and is still there after a reload, in the inspector too.
// - Compact (390): a keyboard resize changes the heading's compact place only; wide stays byte for byte.
// No Chrome is a failure, not a skip.
import { deepEqual, equal, match, notEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../src/model/m1-page.js';
import { ALT, EDITOR, SHIFT, openEditor, until } from '../test-support/dev-editor-tab.mjs';

const PANEL = '[data-slot=agility-block-inspector]';
const APPLY = `${PANEL} ui-button[aria-label=Apply] [data-slot=button]`;
const frameOf = (draft, name) => JSON.stringify(draft.section.layout.frames[name]);
const EDITS = {
  h1: { heading: 'A page that ships its proof', level: 2 },
  p1: { text: 'Every block here was edited through the inspector.' },
  img: { alt: 'A dark triangle on a pale ground.', caption: 'One shape, pinned per frame.' },
  a1: { label: 'Read the guide', href: '/guide' },
};
const BLOCK_INDEX = { h1: 0, p1: 1, img: 2, a1: 3 };
// Saves and reloads on a busy machine.
const WAIT = 20000;

test('the M1 draft is editable through the standalone page, all four blocks, pins only', {
  timeout: 180000,
}, async (t) => {
  const tab = await openEditor(t, 1280, 'light', (section) => {
    for (const key of Object.keys(section)) delete section[key];
    Object.assign(section, createM1Page());
  });
  const { send, evaluate, click, draft } = tab;
  const origin = await evaluate('location.origin');
  const live = async (path = '/live') => (await fetch(new URL(path, origin))).text();
  const saved = async (/** @type {(d: any) => boolean} */ matches, what) => {
    /** @type {any} */ let value;
    await until(async () => matches(value = await draft())
      && await evaluate(`${EDITOR}.readOnly === false && ${EDITOR}.rev === ${JSON.stringify(value.rev)}`), what, WAIT);
    return value;
  };
  const reload = async (width) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await evaluate('window.stale = true');
    equal((await send('Page.navigate', { url: `${origin}/` })).errorText, undefined);
    await until(() => evaluate(`!window.stale && document.readyState === 'complete'
      && ${EDITOR}?.readOnly === false && !!${EDITOR}.section`).catch(() => false), `the page at ${width}`, WAIT);
  };
  const select = async (id) => {
    await evaluate(`document.querySelector('bp-agility [data-block-id=${id}]').scrollIntoView({ block: 'center' })`);
    await click(`bp-agility [data-block-id=${id}]`);
    await until(() => evaluate(`${EDITOR}.selected.join() === '${id}'`), `${id} selected`);
  };
  const field = (name) => `document.querySelector('${PANEL} [name=${name}]')`;

  // The seeded draft is the canonical M1 page, both frames pinned.
  const start = await draft();
  deepEqual(start.section, createM1Page());
  const compact = frameOf(start, 'compact');
  ok(start.section.layout.frames.compact.pin, 'compact carries its pin');
  equal(await evaluate(`${EDITOR}.frame`), 'wide');

  // Wide: drag the heading one column to the right.
  const at = await evaluate(`(() => {
    ${EDITOR}.focusBlock('h1');
    const grip = document.querySelector('bp-agility [data-block-id=h1] [data-move]');
    const { x, y, width, height } = grip.getBoundingClientRect();
    const style = getComputedStyle(document.querySelector('[data-slot=agility-canvas]'));
    return { x: x + width / 2, y: y + height / 2,
      track: parseFloat(style.gridTemplateColumns) + parseFloat(style.columnGap) };
  })()`);
  const mouse = (type, tracks, buttons) => send('Input.dispatchMouseEvent', {
    type, x: at.x + at.track * tracks, y: at.y, buttons,
    button: type === 'mouseMoved' && !buttons ? 'none' : 'left', clickCount: 1,
  });
  await mouse('mouseMoved', 0, 0);
  await mouse('mousePressed', 0, 1);
  await mouse('mouseMoved', 1, 1);
  await mouse('mouseReleased', 1, 0);
  const moved = await saved((d) => d.section.layout.frames.wide.places.h1.area.join(',') === '1,3,4,13', 'the move');
  equal(frameOf(moved, 'compact'), compact, 'a wide move leaves compact as pinned');

  // Wide: each block's own fields, through the inspector and Apply.
  let last = moved;
  for (const [id, values] of Object.entries(EDITS)) {
    await select(id);
    // The panel shows the block's own words (its first field) before any are typed over.
    const [first] = Object.keys(values), now = String(last.section.blocks[BLOCK_INDEX[id]][first]);
    await until(() => evaluate(`${field(first)}.value === ${JSON.stringify(now)}`), `${id} in the panel`);
    for (const [name, value] of Object.entries(values)) {
      await until(() => evaluate(`!!${field(name)}?.closest('ui-field')?.checkVisibility()`), `${id} ${name} field`);
      await evaluate(`Object.assign(${field(name)}, { value: ${JSON.stringify(String(value))} })
        .dispatchEvent(new Event('input'))`);
    }
    await evaluate(`document.querySelector('${APPLY}').scrollIntoView({ block: 'nearest' })`);
    await click(APPLY);
    const block = (d) => d.section.blocks[BLOCK_INDEX[id]];
    last = await saved((d) => Object.entries(values).every(([k, v]) => block(d)[k] === v), `${id} saved`);
    equal(block(last).id, id);
    equal(frameOf(last, 'compact'), compact, `editing ${id} leaves compact as pinned`);
  }
  equal(last.section.layout.frames.wide.places.h1.area.join(','), '1,3,4,13');

  // Every edit shows on the live page, the heading at its new level and the wide move in its grid area.
  const html = await live();
  // The heading's inline style holds a '>' (1rem > 16px), so its attributes are matched lazily.
  match(html, /<h2 data-block="h1" .*?">A page that ships its proof<\/h2>/);
  match(html, /<p data-block="p1" [^>]*>Every block here was edited through the inspector\.<\/p>/);
  match(html, /<img data-block="img" [^>]*alt="A dark triangle on a pale ground\."/);
  match(html, /<figcaption>One shape, pinned per frame\.<\/figcaption>/);
  match(html, /<a data-block="a1" [^>]*href="\/guide">Read the guide<\/a>/);
  match(html, /grid-area:1\/3\/4\/13;/);
  match(html, /grid-area:1\/1\/3\/9;/);

  // Reload: the server and the page both hold the edits, and the inspector shows them.
  await reload(1280);
  deepEqual(await draft(), last);
  equal(await evaluate(`${EDITOR}.rev`), last.rev);
  for (const [id, values] of Object.entries(EDITS)) {
    await select(id);
    for (const [name, value] of Object.entries(values)) {
      await until(async () => await evaluate(`${field(name)}.value`) === String(value), `${id} ${name} reloaded`, WAIT);
    }
  }

  // Compact (390): the heading gets one row shorter by keyboard; only compact changes.
  await reload(390);
  await until(async () => await evaluate(`${EDITOR}.frame`) === 'compact', 'the compact frame at 390');
  const wide = frameOf(last, 'wide');
  await evaluate(`${EDITOR}.focusBlock('h1');
    document.querySelector('[data-slot=agility-canvas]').scrollIntoView({ block: 'center' }); true`);
  equal(await evaluate('document.activeElement?.dataset.blockId'), 'h1');
  const key = (type, k, code, modifiers) => send('Input.dispatchKeyEvent', { type, key: k, code, modifiers });
  await key('rawKeyDown', 'Alt', 'AltLeft', ALT);
  await key('rawKeyDown', 'Shift', 'ShiftLeft', ALT | SHIFT);
  await key('rawKeyDown', 'ArrowUp', 'ArrowUp', ALT | SHIFT);
  await key('keyUp', 'ArrowUp', 'ArrowUp', ALT | SHIFT);
  await key('keyUp', 'Shift', 'ShiftLeft', ALT);
  await key('keyUp', 'Alt', 'AltLeft', 0);
  const resized = await saved((d) => d.section.layout.frames.compact.places.h1.area.join(',') === '1,1,2,9',
    'the compact resize');
  equal(frameOf(resized, 'wide'), wide, 'a compact edit leaves wide as pinned');
  notEqual(frameOf(resized, 'compact'), compact);
  deepEqual(resized.section.layout.frames.compact.pin, createM1Page().layout.frames.compact.pin);
  deepEqual(resized.section.blocks, last.section.blocks);
  match(await live('/live?frame=compact'), /grid-area:1\/1\/2\/9;/);

  await reload(390);
  deepEqual(await draft(), resized);
  equal(await evaluate(`${EDITOR}.rev`), resized.rev);
  match(await evaluate(`document.querySelector('bp-agility [data-block-id=p1]').textContent`), /edited through/);
});
