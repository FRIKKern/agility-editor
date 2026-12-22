// A writer selects words in a paragraph on the page, makes them italic and a link by keyboard, and types on. In a real
// Chrome, with the real shared editor: then the same words and formatting on every surface, undo, redo and a reload.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { EDITOR, SHIFT, until } from '../test-support/dev-editor-tab.mjs';
import { caret, CTRL, TEXT, writing } from '../test-support/rich-writing.mjs';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { project } from '../src/chrome/tui-project.js';
import { renderPageShape } from '../src/canvas/page-render.js';
import { PAGE_QUERY } from '../src/core/page-shape.js';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { findChrome } from './lib/chrome.mjs';
import { DATASET } from './lib/draft.mjs';

const HREF = 'https://example.org/lamps', WORDS = 'A lamp should light the page and not the room.';

const looks = /** @type {const} */ ([[1440, 'light'], [1440, 'dark'], [390, 'light']]);
for (const [width, scheme] of looks) test(`italic and a link typed in the paragraph, ${width} ${scheme}`, {
  timeout: 90000, skip: !findChrome(),
}, async (t) => {
  const page = await writing(t, width, scheme, WORDS), { evaluate, press, type, move, open, saved, block, shot } = page;
  await page.loaded();
  const before = await saved(), size = () => evaluate(`(() => {
    const r = document.querySelector('[data-block-id=p1]').getBoundingClientRect(); return [r.width, r.height]; })()`);
  const closed = await size();
  await shot('rich-1-before');
  await open(2);
  assert.deepEqual(await evaluate(caret), [2, ''], 'the caret is where the writer clicked');
  assert.deepEqual(await size(), closed, 'opening moves nothing');
  await move('ArrowRight', 4, SHIFT);
  assert.deepEqual(await evaluate(caret), [6, 'lamp']);
  await press('i', CTRL);
  await sleep(80);
  assert.equal(await evaluate(`${TEXT}.querySelector('em')?.textContent`), 'lamp');
  await shot('rich-2-italic');
  assert.deepEqual(await saved(), before, 'nothing is saved while the text is open');
  await move('ArrowRight', 1);
  await type('s');
  if (width >= 640) {
    await move('ArrowRight', 1);
    await move('ArrowRight', 6, SHIFT);
    assert.equal((await evaluate(caret))[1], 'should');
    await press('k', CTRL);
    await until(() => evaluate(`!!document.querySelector('[role=dialog] input')`), 'the link field');
    await type(HREF);
    await shot('rich-3-link');
    await press('Enter');
    await sleep(100);
    await type(' now');
  } else {
    await move('ArrowRight', 1);
    await move('ArrowRight', 6, SHIFT);
    await press('k', CTRL);
    await sleep(100);
    const note = await evaluate(`(() => { const n = document.querySelector('[data-slot=agility-key-note]');
      return [n.textContent, n.getBoundingClientRect().height > 10]; })()`);
    assert.deepEqual([/Edit paragraph, below the page/.test(note[0]), note[1]], [true, true], 'the way is seen');
    await shot('rich-3-no-link-here');
  }
  const link = width >= 640;
  await press('Escape');
  await until(async () => (await block()).content, 'the saved paragraph');
  const runs = (await block()).content.blocks[0].content;
  assert.equal(runs.map((run) => run.text).join(''),
    `A lamps should${link ? ' now' : ''} light the page and not the room.`);
  assert.deepEqual(runs[1], { type: 'text', text: 'lamps', marks: [{ type: 'italic' }] });
  if (link) assert.deepEqual(runs.find((run) => run.marks.some((m) => m.href)),
    { type: 'text', text: 'should', marks: [{ type: 'link', href: HREF }] });
  await shot('rich-4-after');
  if (!link) {
    // The note's way is there: the button can be scrolled to, pressed, and opens a field for the address. It is off
    // until the save is done.
    await page.settled(JSON.stringify((await saved()).blocks));
    const place = await evaluate(`(() => {
      const b = document.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]');
      b.scrollIntoView({ block: 'center' });
      const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const at = document.elementFromPoint(x, y), after = document.querySelector('bp-agility').getBoundingClientRect();
      return { x, y, seen: b.contains(at), at: at?.outerHTML.slice(0, 120), button: b.outerHTML.slice(0, 160),
        below: r.top >= after.bottom }; })()`);
    assert.ok(place.seen && place.below, `Edit paragraph can be pressed, below the page: ${JSON.stringify(place)}`);
    for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent',
      { type, x: place.x, y: place.y, button: 'left', clickCount: 1 });
    await until(() => evaluate(`!!document.querySelector('[role=group] input[aria-label="Link URL"]')`),
      'its field for a link');
    await shot('rich-4-edit-paragraph');
    await evaluate(`document.querySelector('ui-button[aria-label="Cancel paragraph"] [data-slot=button]').click()`);
  }

  // The same words and formatting on every surface.
  const now = await saved(), at = (path) => evaluate('location.origin').then((origin) => new URL(path, origin));
  const live = await (await fetch(await at('/live'))).text();
  const { result } = await (await fetch(await at(`/v1/data/query/${DATASET}?perspective=drafts`), { method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: PAGE_QUERY, params: { id: 'm1-page' } }) })).json();
  const mail = inspectSection(now, {}, now.blocks, []);
  const { html: published } = /** @type {any} */ (renderPageShape(result));
  assert.ok(published, 'the published page is drawn');
  for (const [name, html] of [['/live', live], ['published', published], ['email', mail.html]]) {
    assert.match(html, /<em>lamps<\/em>/, `${name} shows the italic words`);
    if (link) assert.ok(html.includes(`href="${HREF}"`), `${name} has the link`);
    assert.ok(html.includes(' light the page and not the room.'), `${name} has every word`);
  }
  const terminal = JSON.stringify(project(now, {}, []).blocks);
  assert.match(terminal, /lamps/);
  if (link) assert.ok(terminal.includes(HREF));

  // Undo, redo and both again after a reload.
  const undo = (side) => evaluate(`${EDITOR}.${side}()`);
  const settled = (want) => page.settled(JSON.stringify(want.blocks));
  assert.ok(await undo('undo'));
  await settled(before);
  assert.ok(await undo('redo'));
  await settled(now);
  await page.send('Page.reload');
  await page.ready();
  assert.deepEqual(await evaluate(`${EDITOR}.section.blocks`), now.blocks);
  assert.ok(await undo('undo'));
  await settled(before);
  assert.ok(await undo('redo'));
  await settled(now);

  // Enter inside the italic words splits them, and typing goes on in the second half.
  await page.loaded();
  await open(5);
  await press('Enter');
  await until(async () => (await saved()).blocks.length === now.blocks.length + 1, 'the split');
  await sleep(150);
  await type('X');
  await press('Escape');
  await until(async () => JSON.stringify(await saved()).includes('Xps'), 'the words typed after the split');
  const parts = (await saved()).blocks.filter((b) => b.type === 'paragraph').map((b) => b.content);
  assert.deepEqual(parts[0], portableParagraph([{ text: 'A ' }, { text: 'lam', italic: true }]));
  assert.match(JSON.stringify(parts[1].blocks[0].content[0]), /Xps.*italic/);
});

test('refused, broken or slow, the editor\'s file leaves today\'s text box', {
  timeout: 90000, skip: !findChrome(),
}, async (t) => {
  const page = await writing(t, 1440, 'light', WORDS), { evaluate, send, press, type, open, block } = page;
  const box = `document.querySelector('[data-block-id=p1] textarea')`;
  const { createServer } = await import('node:http');
  const mute = createServer(() => {});
  await new Promise((done) => mute.listen(0, '127.0.0.1', () => done(undefined)));
  t.after(() => { mute.closeAllConnections(); mute.close(); });
  const { port } = /** @type {import('node:net').AddressInfo} */ (mute.address());
  let words = WORDS;
  await send('Page.enable'); // without it Chrome never runs the script below
  for (const [name, address] of [['refused', '/no-such-file.js'], ['broken', '/barkui/boot.js'],
    ['slow', `http://127.0.0.1:${port}/slow.js`]]) {
    const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `
      new MutationObserver((_, all) => { const m = document.querySelector('meta[name=agility-paper-editor]');
        if (m) { all.disconnect(); m.content = ${JSON.stringify(address)}; m.removeAttribute('data-integrity'); } })
        .observe(document, { childList: true, subtree: true });` });
    await send('Page.reload');
    // The slow one never ends its load, so the page is only as ready as its editor.
    await until(() => evaluate(`${EDITOR}?.readOnly === false && !!document.querySelector('[data-block-id=p1] p')`)
      .catch(() => false), 'the page');
    await until(() => evaluate(`!!document.querySelector('script[src="${address}"]')`), `the ${name} file asked for`);
    await sleep(300);
    assert.equal(await evaluate(`!!customElements.get('bp-paper-canvas')`), false);
    await open(2);
    assert.equal(await evaluate(`document.activeElement === ${box}`), true, `${name}: the plain box opens`);
    await press('End');
    await type('!');
    await press('Escape');
    words += '!';
    await until(async () => (await block()).text === words, `${name}: the words are saved`);
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  }
});
