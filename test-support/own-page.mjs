// Agility's own page, whole, without a browser: its panels, its bar, More, its questions, and its server (/api/draft,
// /api/reset). Every answer waits until the test lets it come, and comes as the test says: as it should, refused, lost
// before anything was stored, or lost after it was.
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { followHands } from '../src/canvas/hands.js';
import { mountBarKeys } from '../src/chrome/bar-keys.js';
import { mountBindingPanel } from '../src/chrome/binding-mount.js';
import { mountBlockInspector } from '../src/chrome/block-inspector-row.js';
import { mountHeader, mountMore } from '../src/chrome/standalone-header.js';
import { bootStandalone } from '../src/chrome/standalone-shell.js';
import { mountWritingPage } from '../src/chrome/writing-page.js';
import { initialPage } from './field-flow-service.mjs';
import { view } from './held-saves.mjs';

const { mountPage } = await import('../src/element/standalone-leave.js');
const { document, Event, CustomEvent } = view;
const body = new view.DOMParser().parseFromString(
  readFileSync(new URL('../index.html', import.meta.url), 'utf8'), 'text/html').body;
export const settled = async () => { for (let i = 0; i < 6; i++) await setImmediate(); };
/** @typedef {'' | 'no' | 'denied' | 'before' | 'after' | 'cut' | 'reason' | 'proxy' | 'twice' | number} How as it
 * should; refused with a reason; the same, as this author may not; no answer, and nothing stored; stored, and no
 * answer; stored, and half an answer; stored, and a reason why it failed; nothing stored, and an answer from something
 * between the page and its server; stored, and sent again by the browser, which the server then refuses; refused with
 * this status */

const PANELS = [{ id: 'block-inspector', mount: (/** @type {any} */ ctx) => mountBlockInspector(ctx) },
  { id: 'binding', mount({ editor: el, details, setFields, onBusy }) {
    const binding = mountBindingPanel(el, details, { onFields: setFields });
    onBusy((busy) => busy ? binding.sync() : binding.setFields(el.fields ?? []));
    return binding.load;
  } }];

/** Last, and before the cursor is put in the title, as on the page itself (../src/element/standalone.js). */
const SHEET = { id: 'writing-page', mount({ doc, editor }) { mountWritingPage(doc, editor); } };

/** The row at the top, which takes Undo and Redo out of the bar, before the look as on the page itself. */
const HEADER = { id: 'header', mount: (/** @type {any} */ ctx) => { mountHeader(ctx); } };

/** @param {any} start @param {object} more @param {() => string} has the version the page on the screen has taken */
function server(start, more, has) {
  const waiting = /** @type {(() => void)[]} */ ([]);
  const s = { page: /** @type {any} */ ({ section: structuredClone(start), fields: [], values: {}, rev: '1',
    start: true, ...more }), how: /** @type {How} */ (''), hold: false, asked: /** @type {string[]} */ ([]),
  /** The page as this author last had it on the server, whoever has changed it since. A newer version that was only
   * read, as after a refused Reset, is not theirs until their page has taken it. */
  mine: /** @type {any} */ (null),
  waiting: () => waiting.length,
  /** Lets one answer come: the oldest, or the one with this number. */
  async answer(/** @type {How} */ how = '', at = 0) {
    s.how = how; waiting.splice(at, 1)[0]?.(); await settled(); s.how = '';
    if (has() === s.page.rev) s.mine = s.page;
  },
  async settle() { await settled(); while (waiting.length) await s.answer(); },
  /** Somebody else stores this in the first block. */ theirs(/** @type {string} */ words) {
    const section = structuredClone(s.page.section);
    section.blocks[0].text = words;
    s.page = { ...s.page, section, start: false, fresh: false, rev: String(Number(s.page.rev) + 1) };
  } };
  const answer = async (/** @type {string} */ path, /** @type {any} */ init) => {
    s.asked.push(`${init?.method ?? 'GET'} ${path}`);
    if (s.hold) await new Promise((done) => { waiting.push(() => done(undefined)); });
    const { how } = s, sent = init?.body ? JSON.parse(init.body) : undefined;
    if (how === 'before') throw new TypeError('Failed to fetch');
    if (how === 'proxy') return new Response('<h1>Bad gateway</h1>', { status: 502 });
    if (how === 'no') return Response.json({ error: 'The disk is full.' }, { status: 500 });
    if (typeof how === 'number') return Response.json({ error: 'Not now.' }, { status: how });
    if (how === 'denied') return Response.json({ error: 'You may not.' }, { status: 403 });
    if (init?.method) {
      if (sent.rev !== s.page.rev) return Response.json({ error: 'changed' }, { status: 409 });
      const rev = String(Number(s.page.rev) + 1);
      s.page = path === '/api/reset' ? { section: structuredClone(start), fields: [], values: {}, rev, start: true }
        : { section: sent.section, fields: sent.fields ?? [], values: sent.values ?? {}, rev };
      s.mine = s.page;
    }
    if (how === 'twice') return Response.json({ error: 'changed' }, { status: 409 });
    if (how === 'after') throw new TypeError('Failed to fetch');
    if (how === 'reason') return Response.json({ error: 'It went wrong.' }, { status: 500 });
    if (how === 'cut') return new Response('{"section":', { headers: { 'content-type': 'application/json' } });
    return Response.json(s.page);
  };
  return Object.assign(s, { fetch: answer });
}

/** @param {any} t @param {any} [start] the page it opens with, and that Reset gives
 * @param {object} [more] what else the server says of it
 * @param {{ again?: boolean, touch?: boolean, sheet?: boolean, header?: boolean }} [who] `again`: in a browser that
 * has been here. `touch`: with a finger, else with a mouse. `sheet`: with the page's own look. `header`: with the row
 * at the top, where Undo and Redo then are */
export async function ownPage(t, start = initialPage().sections[0], more = {},
  { again = false, touch = false, sheet = false, header = false } = {}) {
  const s = server(start, more, () => editor.rev);
  t.mock.method(globalThis, 'fetch', s.fetch);
  view.sessionStorage.clear();
  if (!again) view.localStorage.clear();
  // What the author worked with last.
  const seen = followHands(document, () => {});
  document.dispatchEvent(Object.assign(new view.MouseEvent('pointerdown'), { pointerType: touch ? 'touch' : 'mouse' }));
  seen();
  // The page listens to the document for good: what this one adds goes with it.
  /** @type {any[]} */ const heard = [];
  for (const on of [view, document]) {
    const add = on.addEventListener;
    on.addEventListener = (/** @type {any[]} */ ...how) => { heard.push([on, ...how]); add.apply(on, how); };
    t.after(() => { Reflect.deleteProperty(on, 'addEventListener'); });
  }
  t.after(async () => {
    /** @type {any} */ (document.activeElement)?.blur?.();
    // What still waits is answered, or the page would give it up after the test.
    await s.settle();
    // And a page that is left tries no more.
    view.dispatchEvent(new Event('pagehide'));
    for (const [on, ...how] of heard) on.removeEventListener(...how);
    // A test may open several, one in the other's place: the last one clears up.
    if (editor.isConnected) document.body.replaceChildren();
    await settled();
  });
  document.body.replaceWith(document.importNode(body, true));
  const editor = /** @type {any} */ (document.querySelector('bp-agility'));
  mountBarKeys(document, editor);
  mountMore(document);
  await bootStandalone(editor, /** @type {any} */ ([...PANELS, ...header ? [HEADER] : [],
    ...sheet ? [SHEET] : []]));
  mountPage(document, editor);
  await settled();
  s.mine = s.page;
  s.hold = true;
  const byId = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));
  const at = () => /** @type {any} */ (document.activeElement ?? document.body);
  const key = async (/** @type {string} */ name, props = {}) => {
    at().dispatchEvent(new view.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...props }));
    await settled();
  };
  /** Letters as a browser types them: only where they are taken. */
  const type = async (/** @type {string} */ words) => {
    for (const letter of words) {
      const box = at();
      if (!/^(textarea|input)$/.test(box.localName) || box.readOnly || box.disabled) continue;
      const how = { bubbles: true, cancelable: true, data: letter };
      if (!box.dispatchEvent(new view.InputEvent('beforeinput', how))) continue;
      box.setRangeText(letter, box.value.length, box.value.length, 'end');
      box.dispatchEvent(new Event('input', { bubbles: true }));
      await settled();
    }
  };
  /** A press as with a mouse: what was written in ends first. @param {any} node a button of BarkUI's */
  const press = async (node) => {
    if (node.hasAttribute('disabled') || node.closest('[hidden]')) return false;
    node.dispatchEvent(Object.assign(new view.MouseEvent('pointerdown', { bubbles: true }), { pointerType: 'mouse' }));
    at()?.blur?.();
    node.querySelector('button')?.focus();
    await settled();
    node.dispatchEvent(new view.MouseEvent('pointerup', { bubbles: true }));
    if (node.hasAttribute('disabled') || node.closest('[hidden]')) return false;
    node.dispatchEvent(new view.MouseEvent('click', { bubbles: true }));
    node.dispatchEvent(new CustomEvent('action', { bubbles: true, detail: { waitUntil() {} } }));
    await settled();
    return true;
  };
  const dialogs = () => /** @type {any[]} */ ([...document.querySelectorAll('ui-dialog')]);
  /** What an open question says, or ''. */
  const question = () => dialogs().find(({ open }) => open)
    ?.querySelector('[data-slot=dialog-description]')?.textContent ?? '';
  /** Answers it: with the value of its button, or '' for Cancel. */
  const say = async (/** @type {string} */ value) => {
    const one = dialogs().find(({ open }) => open);
    if (!one) throw new Error('nothing is asked');
    one.open = false;
    one.dispatchEvent(new CustomEvent('openchange', { detail: { value: false, returnValue: value } }));
    await settled();
  };
  /** What stands in the bar's place for words, its buttons in brackets. */
  const line = () => [...document.querySelector('[data-slot=agility-said-line]')?.children ?? []]
    .filter((part) => !(/** @type {any} */ (part).hidden)).flatMap((part) => [...part.children])
    .filter((node) => !(/** @type {any} */ (node).hidden) && node.localName !== 'ui-dialog')
    .filter((node) => node.textContent?.trim())
    .map((node) => node.localName === 'ui-button' ? `[${node.textContent?.trim()}]` : node.textContent).join(' ');
  /** Undo reset, wherever it is offered. */
  const undoButton = () => ['undo-reset', 'undo-reset-more'].map(byId)
    .find((node) => node && !node.closest('[hidden]'));
  return { s, editor, document, byId, at, key, type, press, question, say, line, undoButton,
    /** Opens a block's text and writes at its end. */
    async write(/** @type {string} */ id, /** @type {string} */ words, end = 'Escape') {
      editor.focusBlock(id);
      await settled();
      await key('Enter');
      await type(words);
      if (end) await key(end);
    },
    words: () => /** @type {string[]} */ (editor.section.blocks.map((/** @type {any} */ b) => b.text)),
    stored: () => /** @type {string[]} */ (s.page.section.blocks.map((/** @type {any} */ b) => b.text)),
    /** Whether leaving the page asks. */
    asks: () => !view.dispatchEvent(new Event('beforeunload', { cancelable: true })),
    /** The field in the panel with this name. */
    field: (/** @type {string} */ name) => /** @type {any} */ ([...document.querySelectorAll(
      `[data-slot=agility-block-inspector] [name=${name}]`)].find((node) => !node.closest('[hidden]'))),
    /** The bar's own button, with what it says it would do. @param {'Undo' | 'Redo'} side */
    bar: (side) => /** @type {any} */ (document.querySelector(
      `[data-slot=toolbar] ui-button[aria-label=${side}] [data-slot=button]`)),
    async pressBar(/** @type {'Undo' | 'Redo'} */ side) {
      at()?.blur?.();
      await settled();
      this.bar(side).click();
      await settled();
    },
    async reset(yes = true) {
      await press(byId('reset'));
      if (yes && question()) await say('reset');
    },
  };
}
