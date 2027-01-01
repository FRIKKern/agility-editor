// In a low window the panel's line stays where it is as its form opens over the page: Details is on the same pixel
// open and closed, and a field higher than the room scrolls above it.
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { DETAILS } from '../test-support/details.mjs';
import { openEditor, until } from '../test-support/dev-editor-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const PAINT = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))';
const OPEN = "document.querySelector('.inspector').hasAttribute('data-open')";
/** Where Details stands, how far the page is scrolled, and what has the focus with the room it is seen in. */
const READ = `(() => {
  const aside = document.querySelector('.inspector'), details = document.querySelector('${DETAILS}');
  const at = document.activeElement, box = at.getBoundingClientRect();
  return { details: details.getBoundingClientRect().top, line: details.closest('[data-slot=agility-line-actions]')
    .getBoundingClientRect().top, sheet: aside.getBoundingClientRect().top, long: document.documentElement.scrollHeight
    > innerHeight + 200, name: at.getAttribute('name'), top: box.top, bottom: box.bottom };
})()`;

for (const [id, last] of [['h1', 'anchor'], ['img', 'src'], ['img', 'caption']]) {
  test(`at 1280×600 Details stays put as the form of ${id} opens, focuses ${last} and closes`, {
    timeout: 90000, skip: !findChrome(),
  }, async (t) => {
    const { send, evaluate, click } = await openEditor(t, 1280, 'light', ({ blocks, layout: { frames } }) => {
      blocks.push({ id: 'list', type: 'list', items: Array.from({ length: 30 }, (_, i) => `Point ${i + 1}`) });
      frames.compact.places.list = { area: [30, 1, 50, 9] };
      frames.wide.places.list = { area: [30, 5, 50, 21] };
    });
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 600, deviceScaleFactor: 1, mobile: false });
    await evaluate(`(document.querySelector('bp-agility').select(['${id}']), ${PAINT})`);
    const closed = await evaluate(READ);
    ok(closed.long, 'the page is longer than the window');
    await click(DETAILS);
    await until(() => evaluate(OPEN), 'the open form');
    await evaluate(PAINT);
    const open = await evaluate(READ);
    ok(open.sheet < closed.sheet - 40, `the form is over the page, from ${open.sheet}`);
    equal(open.details, closed.details, 'open');
    // The tall field scrolls under the line's top, and what is typed in is whole.
    await evaluate(`(document.querySelector('.inspector [data-block-type]:not([hidden]) [name=${last}]').focus(),
      ${PAINT})`);
    const typing = await evaluate(READ);
    equal(typing.name, last);
    ok(typing.top >= typing.sheet && typing.bottom <= typing.line, `${last} is at ${typing.top}–${typing.bottom}`);
    equal(typing.details, closed.details, 'with the focus in the tall field');
    await click(DETAILS);
    await until(async () => !(await evaluate(OPEN)), 'the closed form');
    await evaluate(PAINT);
    equal((await evaluate(READ)).details, closed.details, 'closed again');
  });
}
