// Publish request names a number typed under Layout (layout-number-publish.test.mjs) while the author has scrolled the
// bar out of sight: its line is shown at the edge of what they see (said-in-sight.test.mjs), and it is said once. The
// boxes and the browser's top layer are made up here.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { view } from '../test-support/held-saves.mjs';
import { ownPage, settled } from '../test-support/own-page.mjs';

const NAMED = 'Not applied on “Another paragraph”: Column span 0. Enter a whole column span from 1 to 8.';
const box = (/** @type {number} */ top, /** @type {number} */ height, width = 390) => (
  { top, height, left: 0, width, bottom: top + height, right: width });

/** A browser with a top layer, and the place for messages `at` px down in a window of 844 px. @param {any} t */
function scrolled(t) {
  const win = /** @type {any} */ (view), { prototype } = win.HTMLElement, doc = win.document;
  const it = { at: 100, layer: new Set() };
  const { getBoundingClientRect } = win.Element.prototype, { innerHeight, innerWidth } = win;
  Object.defineProperty(win, 'visualViewport', { configurable: true, value: Object.assign(new win.EventTarget(),
    { offsetTop: 0, offsetLeft: 0, height: 844, width: 390, scale: 1 }) });
  Object.assign(win, { innerHeight: 844, innerWidth: 390, IntersectionObserver: class {
    constructor(/** @type {any} */ run) { this.run = run; }
    observe(/** @type {any} */ node) {
      this.on = true;
      setTimeout(() => {
        if (!this.on) return;
        const place = node.getBoundingClientRect();
        const top = Math.max(place.top, 0), bottom = Math.max(top, Math.min(place.bottom, 844));
        const seen = bottom > top ? box(top, bottom - top) : box(0, 0, 0);
        this.run([{ boundingClientRect: place, intersectionRect: seen }]);
      });
    }
    disconnect() { this.on = false; }
  } });
  Object.assign(prototype, { showPopover() { it.layer.add(this); }, hidePopover() { it.layer.delete(this); } });
  doc.elementsFromPoint = () => [doc.body];
  win.Element.prototype.getBoundingClientRect = function () {
    return /^agility-said(-line)?$/.test(this.dataset?.slot ?? '') ? box(it.at, 40) : box(0, 0, 0);
  };
  t.after(() => {
    Object.assign(win, { innerHeight, innerWidth });
    win.Element.prototype.getBoundingClientRect = getBoundingClientRect;
    for (const [on, name] of [[win, 'IntersectionObserver'], [win, 'visualViewport'],
      [prototype, 'showPopover'], [prototype, 'hidePopover'], [doc, 'elementsFromPoint']]) {
      Reflect.deleteProperty(on, name);
    }
  });
  return it;
}

for (const header of [true, false]) {
  const where = header ? 'the row at the top' : 'the bar';
  test(`${where} is out of sight as the number is named: its line is in sight, and it is said once`, async (t) => {
    const it = scrolled(t), me = await ownPage(t, undefined, {}, { header }), { s, editor, document } = me;
    s.hold = false;
    editor.focusBlock('p1');
    await settled();
    const layout = document.querySelector('ui-button[aria-label=Layout] [data-slot=button]');
    layout.tabIndex = 0; // BarkUI does it in a browser
    layout.click();
    await settled();
    const span = () => document.querySelector('[data-slot=agility-place-inspector] [name=colSpan]');
    span().focus();
    span().value = '0';
    span().dispatchEvent(new view.Event('input', { bubbles: true }));
    editor.setProof({ status: 'pass', rev: editor.rev, laws: [],
      diffs: [320, 375, 768, 1280, 1440].map((width) => ({ width, changed_px: 0 })) });
    assert.ok(editor.isProofClean());
    it.at = -600;
    view.dispatchEvent(new view.Event('scroll'));
    await pause(60);
    const line = document.querySelector('[data-slot=agility-said-line]');
    assert.equal(it.layer.has(line), false, 'nothing is said yet');
    /** @type {string[]} */ const aloud = [];
    const heard = new view.MutationObserver((all) => {
      for (const { addedNodes } of all) for (const node of addedNodes) aloud.push(node.textContent ?? '');
    });
    heard.observe(document.querySelector('[data-slot=agility-said-aloud]'), { childList: true });
    const ask = async () => {
      editor.dispatchEvent(new view.CustomEvent('bp-agility:publish-request',
        { bubbles: true, detail: { rev: editor.rev } }));
      await pause(120);
    };
    await ask();
    assert.equal(me.line(), NAMED);
    assert.deepEqual([it.layer.has(line), line.style.position, line.style.inset], [true, 'fixed', '8px auto auto 8px']);
    assert.deepEqual(aloud, [NAMED]);
    await ask();
    assert.deepEqual([me.line(), aloud, it.layer.has(line)], [NAMED, [NAMED, NAMED], true], 'once for each press');
    assert.deepEqual([span().value, s.asked.includes('PUT /api/draft')], ['0', false]);
    it.at = 100;
    view.dispatchEvent(new view.Event('scroll'));
    await pause(60);
    assert.deepEqual([it.layer.has(line), me.line()], [false, NAMED], 'back in its place, with its words');
    it.at = -600;
    view.dispatchEvent(new view.Event('scroll'));
    await pause(60);
    assert.ok(it.layer.has(line));
    span().value = '9';
    span().dispatchEvent(new view.Event('input', { bubbles: true }));
    await pause(120);
    assert.deepEqual([me.line(), it.layer.has(line), aloud], ['', false, [NAMED, NAMED]],
      'it goes as it is corrected');
    heard.disconnect();
  });
}
