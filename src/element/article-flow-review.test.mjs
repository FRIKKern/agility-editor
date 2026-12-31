import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { standaloneFixture } from '../../test-support/standalone-shell.mjs';
import { bootStandalone } from '../chrome/standalone-shell.js';
import { dispatchFrom, mount } from './embed-harness.mjs';

function keys(el, id) {
  el.focusBlock(id);
  const block = () => el.querySelector(`[data-block-id="${id}"]`);
  return {
    press: key => dispatchFrom(block(), 'keydown', { key, altKey: true }),
    release: () => dispatchFrom(block(), 'keyup', { key: 'Alt', altKey: false }),
    message: () => el.querySelector('[data-slot="agility-key-note"]')?.textContent ?? '',
  };
}

test('standalone saves the horizontal nudge and the next slot when Alt stays held', async t => {
  const { editor, initial, fetch } = standaloneFixture(t);
  initial.section = startPage();
  const { el } = mount({ frame: 'wide' }, initial.section);
  // Exercise the shell's actual read-only gate and draft PUT with the mounted canvas underneath its panel fixture.
  for (const key of ['section', 'rev', 'readOnly']) {
    Object.defineProperty(editor, key, { get: () => el[key], set: value => { el[key] = value; } });
  }
  for (const name of ['toggleAttribute', 'setAttribute', 'removeAttribute', 'getAttribute', 'hasAttribute']) {
    editor[name] = el[name].bind(el);
  }
  el.addEventListener('bp-agility:ops', () => editor.dispatchEvent(new Event('bp-agility:ops')));
  await bootStandalone(editor);
  const { press, release } = keys(el, 'h1');
  press('ArrowRight');
  press('ArrowDown');
  release();
  assert.equal(el.readOnly, true);
  await setImmediate();
  assert.equal(el.readOnly, false);
  const saved = JSON.parse(fetch.mock.calls.at(-1).arguments[1].body).section;
  assert.equal(saved.blocks[1].id, 'h1');
  assert.deepEqual(saved.layout.frames.wide.places.h1.area, [3, 6, 6, 22]);
  assert.deepEqual(saved, el.section);
  assert.ok(el.undo());
  assert.deepEqual(el.section, initial.section);
});

for (const accept of [false, true]) {
  test('Core 0.2 waits for ' + (accept ? 'acceptance to announce the ordinal' : 'refusal to announce its reason'),
    async () => {
      const page = startPage();
      page.blocks[1] = { id: 'p1', type: 'quote', text: 'Take your time' };
      const { el, details } = mount({ contract: '0.2', frame: 'wide' }, page);
      el.accept = async () => {
        if (!accept) throw new Error('Declined by the publisher');
        return { rev: '2', field_revs: {} };
      };
      const { press, message } = keys(el, 'p1');
      press('ArrowDown');
      assert.doesNotMatch(message(), /Moved|Block 3 of 4/);
      await setImmediate();
      if (accept) {
        assert.match(message(), /Moved Quote.*Block 3 of 4/);
        assert.equal(el.section.blocks[2].id, 'p1');
      } else {
        assert.deepEqual(el.section, page);
        assert.match(message(), /Declined by the publisher/);
        assert.doesNotMatch(message(), /Moved Quote|Block 3 of 4/);
        assert.equal(details('error').length, 1);
        assert.equal(el.undo(), false);
      }
    });
}
