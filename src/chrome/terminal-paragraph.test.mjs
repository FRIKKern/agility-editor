import { deepEqual, equal, match, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { wholePage } from '../../test-support/whole-page.mjs';
import { FORM } from '../canvas/open-form.js';
import { paragraphRuns } from '../model/paragraph-runs.js';
import { mountSurfaceSwitch } from './surface-switch.js';

const draft = 'The trail goes over the ridge.';

/** @param {import('node:test').TestContext} t */
function editing(t) {
  const page = wholePage(t, { p1: { text: 'The trail' } });
  const { main, aside, editor, doc } = page, win = doc.defaultView;
  const surfaces = mountSurfaceSwitch(main, main, editor, null, aside);
  surfaces.sync(editor.section, undefined);
  editor.focusBlock('p1');
  page.press('Edit paragraph');
  const form = doc.querySelector(FORM), box = form.querySelector('textarea');
  equal(doc.activeElement, box);
  box.value = draft;
  box.dispatchEvent(new win.Event('input', { bubbles: true }));
  equal(page.block('p1').text, 'The trail');
  equal(page.steps.length, 0);
  const go = (extra = {}) => !doc.activeElement.dispatchEvent(new win.KeyboardEvent('keydown',
    { key: 'F8', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true, ...extra }));
  return { ...page, form, box, go, region: surfaces.previews.tui.region };
}

test('Ctrl+Shift+F8 applies Edit paragraph once and focuses Terminal', t => {
  const { go, form, region, doc, block, steps } = editing(t);
  const handled = go();
  equal(steps.length, 1);
  deepEqual(paragraphRuns(block('p1').content), [{ text: draft }]);
  equal(form.isConnected, false);
  equal(region.hidden, false);
  equal(doc.activeElement, region.querySelector('pre'));
  ok(handled);
});

test('Ctrl+Shift+F8 from an unused link keeps both fields and explains why Web stays open', t => {
  const { go, form, box, region, doc, block, steps } = editing(t);
  const link = form.querySelector('input'), address = 'https://example.test/trail';
  link.focus();
  link.value = address;
  link.dispatchEvent(new doc.defaultView.Event('input', { bubbles: true }));
  equal(doc.activeElement, link);
  const handled = go();
  match(form.querySelector('[role=status]').textContent, /Press Apply link/);
  equal(region.hidden, true);
  equal(doc.activeElement, box);
  deepEqual([box.value, link.value], [draft, address]);
  equal(steps.length, 0);
  equal(block('p1').text, 'The trail');
  ok(handled);
});

test('other F8 presses, Undo and Redo stay in Edit paragraph', t => {
  const { go, editor, region, doc, box, steps } = editing(t);
  const heard = [];
  editor.addEventListener('keydown', event => heard.push(event.key));
  for (const extra of [{ ctrlKey: false }, { shiftKey: false }, { altKey: true }, { metaKey: true },
    { repeat: true }, { isComposing: true }, { keyCode: 229 }, { key: 'z', shiftKey: false }, { key: 'z' }]) {
    equal(go(extra), false);
  }
  deepEqual(heard, []);
  equal(region.hidden, true);
  equal(doc.activeElement, box);
  equal(box.value, draft);
  equal(steps.length, 0);
});
