// Pin frame and Reset to derived layout from Layout, the block inspector's panel that ships, on the element itself.
// Layout used to hide both buttons and drop every op but place, so nothing an author could press pinned or unpinned a
// frame. Here the panel (in jsdom) drives <bp-agility> (in the stub DOM, src/element/embed-harness.mjs) through its own
// controller: Pin frame pins the frame the canvas draws, Reset to derived layout unpins it, each is one undo step
// named by the screen size, Undo and Redo take each back and forth exactly, and wide never changes. That holds on a
// wide-only section, whose compact frame is implied until it is pinned, and on one that stores its compact frame.
// The two buttons come after Apply layout, so Row stays one Tab from Layout's own button. Any other op is dropped.
// Pure Node.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { startPage } from '../scripts/lib/start-page.mjs';
import { compactOrder } from '../src/canvas/article-order.js';
import { resolvePlaces } from '../src/canvas/grid.js';
import { mountPlaceFields } from '../src/chrome/block-inspector-place.js';
import { createPlaceInspector } from '../src/chrome/place-inspector.js';
import { mount } from '../src/element/embed-harness.mjs';
import { initCompactFrame } from '../src/geometry/compact-policy.js';
import { createM1Page } from '../src/model/m1-page.js';
import { validateSection } from '../src/model/place.js';

/** @typedef {import('../src/model/types.js').Section} Section */

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const PIN = 'Pin frame', RESET = 'Reset to derived layout';
const OWNER = { by: 'owner', reason: 'Pin frame' };

/** The starting page, storing only its wide frame. */
function wideOnly() {
  const section = createM1Page();
  delete section.layout.frames.compact;
  return section;
}

const M0 = initCompactFrame(wideOnly()).section.layout.frames.compact.places;
const WIDE = createM1Page().layout.frames.wide;

/**
 * Layout mounted over <bp-agility> showing `section` in `frame`, with `id` selected. The panel's host is a jsdom
 * element that reads and applies through the element, and hears its select and ops events.
 * @param {import('node:test').TestContext} t @param {Section} section
 */
async function layout(t, section, frame = 'compact', id = 'h1') {
  const { el } = mount({ frame }, section);
  const { window } = new JSDOM('<bp-agility></bp-agility>', { pretendToBeVisual: true });
  t.after(() => window.close());
  const doc = window.document;
  const host = doc.querySelector('bp-agility');
  Object.defineProperties(host, {
    section: { get: () => el.section }, selected: { get: () => el.selected }, frame: { get: () => el.frame },
    fields: { get: () => el.fields }, apply: { value: (/** @type {any} */ ops, /** @type {string} */ label) =>
      el.apply(ops, label) },
  });
  for (const name of ['select', 'ops'])
    el.addEventListener(`bp-agility:${name}`, () => host.dispatchEvent(new window.Event(`bp-agility:${name}`)));
  const panel = doc.createElement('section');
  panel.appendChild(doc.createElement('div')).dataset.slot = 'agility-block-actions';
  doc.body.append(panel);
  /** @type {((op: any) => void) | undefined} */ let onOp;
  const sync = mountPlaceFields(doc, /** @type {any} */ (host), panel, () => el.readOnly, (d, options) => {
    onOp = options.onOp;
    return createPlaceInspector(d, options);
  });
  // BarkUI makes each button's slot focusable; jsdom has no BarkUI.
  for (const slot of panel.querySelectorAll('ui-button > [data-slot=button]')) slot.setAttribute('tabindex', '0');
  el.select([id]);
  await setImmediate();
  const button = (/** @type {string} */ label) => /** @type {HTMLElement} */ (panel.querySelector(
    `[data-slot=agility-place-inspector] ui-button[aria-label="${label}"]`));
  const shown = () => [PIN, RESET].filter((label) => !button(label).hidden);
  const press = async (/** @type {string} */ label) => {
    button(label).querySelector('[data-slot=button]')?.dispatchEvent(new window.Event('click'));
    await setImmediate();
  };
  const focused = () => doc.activeElement?.closest('ui-button')?.getAttribute('aria-label') ?? null;
  /** One history step, with the panel synced after it as the element's ops event does. */
  const step = async (/** @type {'undo' | 'redo'} */ side) => {
    assert.ok(el[side](), side);
    await setImmediate();
  };
  return { el, doc, panel, button, shown, press, focused, step, sync, onOp: /** @type {(op: any) => void} */ (onOp) };
}

/** The section is whole and wide is as the page stored it. @param {Section} section @param {string} what */
function wideKept(section, what) {
  assert.deepEqual(validateSection(section), [], what);
  assert.deepEqual(section.layout.frames.wide, WIDE, `${what}: wide untouched`);
}

test('in Layout, Pin frame and Reset come after Apply layout, and show for the frame being edited', async (t) => {
  const i = await layout(t, wideOnly());
  const inspector = i.panel.querySelector('[data-slot=agility-place-inspector]');
  const order = [...inspector.children].map((node) => node.querySelector('input')?.name
    ?? node.getAttribute('aria-label') ?? node.getAttribute('data-slot'));
  assert.deepEqual(order.slice(-3), ['Apply layout', PIN, RESET], 'after Apply layout');
  assert.ok(order.indexOf('row') < order.indexOf('Apply layout'), 'Row stays the first stop');
  assert.equal(inspector.querySelector('[data-slot=agility-place-status]').textContent, 'Changes the Compact layout');
  assert.deepEqual(i.shown(), [PIN], 'an implied compact frame is derived: Pin frame');
  assert.equal(i.button(PIN).hasAttribute('disabled'), false);

  // Wide is the reference frame, pinned: neither shows.
  const wide = await layout(t, wideOnly(), 'wide');
  assert.deepEqual(wide.shown(), []);
  assert.equal(wide.panel.querySelector('[data-slot=agility-place-status]').textContent, 'Changes the Wide layout');
});

test('a wide-only section: Pin frame and Reset from Layout, each undone and redone, wide untouched', async (t) => {
  const i = await layout(t, wideOnly());
  assert.deepEqual(resolvePlaces(i.el.section, 'compact'), M0, 'the canvas draws the M0 frame');

  await i.press(PIN);
  const pinned = i.el.section;
  assert.deepEqual(pinned.layout.frames.compact, { cols: 8, pin: OWNER, places: M0 }, 'pins what the canvas drew');
  wideKept(pinned, 'pinned');
  assert.deepEqual(i.shown(), [RESET]);
  assert.equal(i.focused(), RESET, 'focus goes to the button that took its place');

  await i.step('undo');
  assert.deepEqual(i.el.section, wideOnly(), 'Undo leaves the section wide-only again');
  assert.equal(i.el.redoTitle(), 'Redo Pinned the Compact layout', 'one step, named by the screen size');
  assert.deepEqual(i.shown(), [PIN]);
  await i.step('redo');
  assert.deepEqual(i.el.section, pinned, 'Redo pins it again');
  assert.deepEqual(i.shown(), [RESET]);

  await i.press(RESET);
  const reset = i.el.section;
  assert.deepEqual(reset.layout.frames.compact, { cols: 8 }, 'unpinned, the frame kept');
  assert.deepEqual(resolvePlaces(reset, 'compact'), M0, 'and drawn from the M0 suggestion again');
  wideKept(reset, 'reset');
  assert.deepEqual(i.shown(), [PIN]);
  assert.equal(i.focused(), PIN);

  await i.step('undo');
  assert.deepEqual(i.el.section, pinned, 'Undo pins it back');
  assert.equal(i.el.redoTitle(), 'Redo Reset the Compact layout');
  await i.step('undo');
  assert.deepEqual(i.el.section, wideOnly());
  assert.equal(i.el.undo(), false, 'two steps, no more');
  await i.step('redo');
  await i.step('redo');
  assert.deepEqual(i.el.section, reset);
  assert.deepEqual(i.shown(), [PIN]);
});

test('a stored compact frame: Reset, then Pin frame on the derived frame, undone back to the page', async (t) => {
  const page = createM1Page();
  const i = await layout(t, page, 'compact', 'p1');
  assert.deepEqual(i.shown(), [RESET], 'the page pins its compact frame');

  await i.press(RESET);
  const derived = i.el.section;
  assert.deepEqual(derived.layout.frames.compact, { cols: 8 });
  wideKept(derived, 'reset');
  const drawn = resolvePlaces(derived, 'compact');

  await i.press(PIN);
  const pinned = i.el.section;
  assert.deepEqual(pinned.layout.frames.compact, { cols: 8, pin: OWNER, places: drawn },
    'a derived frame pins as drawn, by the owner');
  wideKept(pinned, 'pinned');
  assert.equal(i.focused(), RESET);

  await i.step('undo');
  assert.deepEqual(i.el.section, derived);
  assert.equal(i.el.redoTitle(), 'Redo Pinned the Compact layout');
  await i.step('undo');
  assert.deepEqual(i.el.section, page, 'back to the page as stored, its own pin and places');
  assert.deepEqual(i.shown(), [RESET]);
  await i.step('redo');
  await i.step('redo');
  assert.deepEqual(i.el.section, pinned);
});

test('read-only, neither applies; any op but place and pin-frame is dropped', async (t) => {
  const i = await layout(t, wideOnly());
  i.el.setAttribute('readonly', '');
  i.sync();
  assert.equal(i.button(PIN).hasAttribute('disabled'), true, 'locked with the editor');
  await i.press(PIN);
  i.onOp({ op: 'pin-frame', section: 's1', frame: 'compact', pin: OWNER, places: M0 });
  assert.deepEqual(i.el.section, wideOnly(), 'read-only: nothing applied');
  i.el.removeAttribute('readonly');
  i.sync();

  const s = i.el.section;
  for (const op of [
    { op: 'relate', section: s.id, from: 'h1', to: 'p1', kind: 'caption' },
    { op: 'set-section-variant', section: s.id, variant: 'dark' },
    { op: 'remove-block', section: s.id, id: 'h1' },
    { op: 'patch-block', section: s.id, id: 'h1', patch: { text: 'Gone' } },
    { op: 'pin-frames', section: s.id, frame: 'compact', pin: OWNER, places: M0 },
  ]) {
    i.onOp(op);
    await setImmediate();
    assert.deepEqual(i.el.section, wideOnly(), `${op.op} is dropped`);
  }
  assert.equal(i.el.undo(), false, 'nothing reached the history');
  await i.press(PIN);
  assert.deepEqual(i.el.section.layout.frames.compact.pin, OWNER, 'and Pin frame still applies');
});

test('resetting a separate Compact to derived follows the article even after pinning again', async (t) => {
  const page = startPage();
  page.layout.compactOrder = 'separate';
  page.layout.frames.compact.places.a1.area = [6, 1, 8, 9];
  page.layout.frames.compact.places.img.area = [8, 1, 14, 9];
  const i = await layout(t, page);
  await i.press(RESET);
  assert.deepEqual(i.el.section.layout.frames.compact, { cols: 8 });
  assert.equal(i.el.section.layout.compactOrder, 'article');
  await i.step('undo');
  assert.deepEqual(i.el.section, page);
  await i.step('redo');
  await i.press(PIN);
  assert.ok(compactOrder(i.el.section)?.follows);
});
