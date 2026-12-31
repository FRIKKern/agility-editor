import { deepEqual, equal } from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { keepOneHeight } from './one-height.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const soon = () => new Promise((done) => setTimeout(done));

/** A header with room for `room` px of the last button in its row, 88 px high, or 164 where that needs its own. */
function header(room) {
  const { window: win } = new JSDOM('<header data-next=check><b id=check><ui-button><button data-slot=button>'
    + 'Check page</button></ui-button></b>'
    + '<div data-slot=agility-publish style="position: relative; display: none"><span data-slot=button tabindex=0>'
    + 'Publish request</span></div></header>');
  const node = /** @type {HTMLElement} */ (win.document.querySelector('header'));
  const [check, group] = /** @type {HTMLElement[]} */ ([...node.children]);
  const publish = /** @type {HTMLElement} */ (group.firstElementChild);
  const drawn = (/** @type {HTMLElement} */ { style }) => style.display !== 'none' && style.position !== 'absolute';
  Object.defineProperty(node, 'offsetHeight', { get() {
    const wide = drawn(check) ? 192 : drawn(group) ? publish.style.inlineSize ? 187 : 268 : 0;
    return wide > room ? 164 : 88;
  } });
  const word = /** @type {HTMLElement} */ (check.querySelector('button'));
  word.getBoundingClientRect = () => /** @type {DOMRect} */ ({ width: 192 });
  keepOneHeight(node);
  return { node, publish, look: () => [node.offsetHeight, publish.style.whiteSpace, check.style.display,
    group.style.position], async next(/** @type {'check' | 'publish'} */ step) {
    check.style.display = step === 'check' ? '' : 'none';
    group.style.display = step === 'check' ? 'none' : '';
    if (step === 'publish') publish.focus();
    node.dataset.next = step;
    await soon();
  } };
}

test('Publish request stands in two lines where one would make the header higher as the check passes', async () => {
  const { node, publish, look, next } = header(200);
  equal(node.offsetHeight, 88);
  await next('publish');
  deepEqual(look(), [88, 'normal', 'none', 'relative']);
  equal(node.ownerDocument.activeElement, publish, 'and keeps the focus');
  await next('check');
  deepEqual(look(), [88, '', '', 'relative'], 'an edit takes it all back');
});

test('it stays in one line where that has room, and where Check page needs a row of its own too', async () => {
  for (const [room, high] of [[300, 88], [150, 164]]) {
    const { look, next } = header(room);
    await next('publish');
    deepEqual(look(), [high, '', 'none', 'relative'], `${room} px`);
  }
});
