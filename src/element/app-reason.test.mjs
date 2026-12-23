// When an app's own `accept` says no and why, the author reads it: in the bar for a text on the page, and in the form
// for a paragraph. It is text and never markup. What a server or the browser says is not for the author.
import { equal, match, ok } from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { document, mount, window } from '../../test-support/refused-page.mjs';
import { mountParagraphEditor } from '../chrome/paragraph-editor.js';
import { createM1Page } from '../model/m1-page.js';

const NO = 'Closed until noon. Call Kari.';
const usual = 'Heading “Hero” not saved: the editor refused the edit. The words stay in the box. ';
const own = (/** @type {string} */ words) =>
  `Heading “Hero” not saved: the editor refused the edit: ${words}. The words `;
const LONG = 'The office is closed because the harbour is being painted this week and nobody is at the desk before '
  + 'noon on any of the days, so please call.';

/** @param {import('node:test').TestContext} t @param {(ops: any[]) => any} accept */
async function refused(t, accept, contract = '0.1') {
  const page = mount(t);
  if (contract === '0.2') {
    page.el.contract = contract;
    page.el.section = { ...createM1Page(), _rev: 'r1', field_revs: {} };
  }
  page.el.accept = accept;
  page.open('h1', 'Hello');
  page.key('Escape');
  await pause(60);
  return page;
}

for (const contract of ['0.1', '0.2']) test(`the app’s own reason stands in the bar, contract ${contract}`, async t => {
  for (const accept of [async () => { throw new Error(NO); }, () => { throw new Error(NO); }]) {
    const page = await refused(t, accept, contract);
    ok(page.why().startsWith(own('Closed until noon. Call Kari')), page.why());
    equal(page.find('agility-not-taken').dataset.said,
      '“Hero” not saved: Closed until noon. Call Kari. Esc tries again.', 'in little room too');
  }
});

test('markup in it is only text, and a long one ends at a whole word', async t => {
  const page = await refused(t, async () => { throw new Error('<img src=x onerror=alert(1)> <b>Closed</b>'); });
  match(page.why(), /<img src=x onerror=alert\(1\)> <b>Closed<\/b>\. The words stay/);
  equal(page.el.querySelector('[data-slot=agility-said] :is(img, b)'), null);
  const long = await refused(t, async () => { throw new Error(LONG); });
  match(long.why(), /nobody is at the desk before noon on any of the… The words stay/);
});

test('without words for the author the usual sentence stands', async t => {
  for (const accept of [async () => { throw new Error(''); }, async () => { throw new TypeError('Failed to fetch'); },
    async () => ({ nothing: true }), async () => { throw 'No'; },
    async () => { throw new window.DOMException('Aborted', 'AbortError'); }]) {
    const page = await refused(t, accept);
    ok(page.why().startsWith(usual), page.why());
  }
  const page = await refused(t, async () => ({ status: 412, code: 'stale', message: 'Rev mismatch at h1' }), '0.2');
  ok(page.why().startsWith(usual), `what a server answers is for the app: ${page.why()}`);
});

test('the paragraph form says it too, and keeps the words', async t => {
  const page = mount(t), { el } = page;
  globalThis.DOMParser = window.DOMParser;
  const flow = { target: id => el.section.blocks.find(block => block.id === id), prose: () => true, valueOf: () => null,
    edit: (id, text) => el.apply({ op: 'patch-block', id, set: { text: 'Other words' } }) };
  const panel = document.body.appendChild(document.createElement('div'));
  t.after(() => panel.remove());
  const editor = mountParagraphEditor(el, panel, /** @type {any} */ (flow), []);
  page.pick('p1');
  editor.sync();
  panel.querySelector('ui-button[aria-label="Edit paragraph"] [data-slot=button]').click();
  const form = () => el.querySelector('[role=group][aria-label="Edit paragraph"]');
  const apply = () => {
    form().querySelector('ui-button[aria-label="Apply paragraph"] [data-slot=button]').click();
    return form().querySelector('[role=status]').textContent;
  };
  ok(form(), 'the form is open');
  const words = form().querySelector('textarea');
  words.value = 'Other words';
  words.dispatchEvent(new window.Event('input', { bubbles: true }));
  el.accept = () => { throw new Error(NO); };
  equal(apply(), 'The editor refused the change: Closed until noon. Call Kari.');
  equal(form().querySelector('textarea').value, 'Other words', 'and the words are still there');
  el.accept = () => { throw new TypeError('x is undefined'); };
  equal(apply(), 'The editor refused the change.');
});
