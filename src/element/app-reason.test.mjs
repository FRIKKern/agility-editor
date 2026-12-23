// When an app's own `accept` says no and why, the author reads it in the bar. It is text and never markup. What a
// server or the browser says is not for the author.
import { equal, match, ok } from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { mount, window } from '../../test-support/refused-page.mjs';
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

test('in little room names are shortened, and never the app’s own words, also where those are in quotes', async t => {
  const page = mount(t), { el } = page;
  const own = 'The page “Opening hours for the summer and the autumn of next year” is locked';
  const height = Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, 'offsetHeight');
  // As a line of 60 letters is drawn.
  Object.defineProperty(window.HTMLElement.prototype, 'offsetHeight', { configurable: true, get() {
    return this.closest('[hidden]') ? 0 : 20 * Math.ceil((this.dataset.said ?? this.textContent).length / 60); } });
  t.after(() => Object.defineProperty(window.HTMLElement.prototype, 'offsetHeight', height));
  const section = createM1Page();
  delete section.blocks[0].label;
  section.blocks[0].heading = 'Warm water from the harbour and the old engine';
  el.section = section;
  el.accept = async () => { throw new Error(own); };
  page.open('h1', 'Hello');
  page.key('Escape');
  await pause(60);
  const drawn = page.find('agility-not-taken').dataset.said;
  ok(drawn.includes(own), drawn);
  match(drawn, /^“[^”]*…” not saved: /);
});

test('a short reason that also stands in the name doesn’t keep the name from being shortened', async t => {
  const page = mount(t), { el } = page, section = createM1Page();
  const height = Object.getOwnPropertyDescriptor(window.HTMLElement.prototype, 'offsetHeight');
  Object.defineProperty(window.HTMLElement.prototype, 'offsetHeight', { configurable: true, get() {
    return this.closest('[hidden]') ? 0 : 20 * Math.ceil((this.dataset.said ?? this.textContent).length / 60); } });
  t.after(() => Object.defineProperty(window.HTMLElement.prototype, 'offsetHeight', height));
  delete section.blocks[0].label;
  section.blocks[0].heading = 'Closed on Sundays and all through the holidays';
  el.section = section;
  el.accept = async () => { throw new Error('Closed'); };
  page.open('h1', 'Hello');
  page.key('Escape');
  await pause(60);
  match(page.find('agility-not-taken').dataset.said, /^“Closed on[^”]*…” not saved: Closed\. Esc tries again\.$/);
});
