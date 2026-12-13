// An edit made after the server refused a Reset or an Undo reset is unsaved, as a refused save's is: Copy my edit
// shows, leaving the page warns, and Load asks first. With no edit since the refusal Copy stays hidden and Load asks
// nothing. The conflict's buttons wrap at large text, and Escape from Load's dialog brings Load back into view.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { madeParts, pressReset, standaloneFixture as fixture } from '../../test-support/standalone-shell.mjs';
import { BUTTON_WRAP } from './button.js';
import { bootStandalone } from './standalone-shell.js';

const REFUSED = async () => Response.json({ error: 'Rev conflict' }, { status: 409 });

/** Boots and saves one edit, then the server refuses `what`: a Reset, or an Undo reset after a reset.
 * @param {import('node:test').TestContext} t @param {'reset' | 'undo reset'} what */
async function refused(t, what) {
  const parts = fixture(t);
  const made = madeParts(parts.doc);
  await bootStandalone(parts.editor);
  const mine = structuredClone(parts.initial.section);
  mine.blocks[0].heading = 'Mine';
  parts.editor.section = mine;
  parts.editor.dispatchEvent(new Event('bp-agility:ops'));
  await setImmediate();
  if (what === 'undo reset') {
    pressReset(parts.elements);
    await setImmediate();
  }
  parts.fetch.mock.mockImplementationOnce(REFUSED);
  if (what === 'reset') pressReset(parts.elements);
  else parts.elements.get('undo-reset').dispatchEvent(new Event('action'));
  await setImmediate();
  assert.equal(parts.editor.getAttribute('draft-unsaved'), 'conflict');
  const leave = () => parts.doc.defaultView.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  return { ...parts, made, leave };
}

for (const what of /** @type {const} */ (['reset', 'undo reset'])) {
  test(`an edit after a refused ${what} shows Copy my edit, warns on leaving, and Load asks first`, async (t) => {
    const { editor, fetch, made, leave } = await refused(t, what);
    const page = structuredClone(editor.section);
    assert.equal(made.get('copy-edit').hidden, true, 'nothing is unsaved yet');
    assert.equal(leave(), true, 'leaving loses nothing');

    const calls = fetch.mock.callCount();
    const edited = structuredClone(page);
    edited.blocks[1].text = 'Typed after the refusal';
    editor.section = edited;
    editor.dispatchEvent(new Event('bp-agility:ops'));
    await setImmediate();
    assert.equal(fetch.mock.callCount(), calls, 'nothing is saved over the newer version');
    assert.equal(made.get('copy-edit').hidden, false, 'Copy my edit offers the unsaved words');
    assert.equal(leave(), false, 'leaving the page warns');
    made.get('load-newer').dispatchEvent(new Event('action'));
    assert.equal(made.get('dialog').open, true, 'Load says the edit will be lost, and Copy is there');
    made.get('dialog').open = false;

    // Undone back to the page this tab last saved: nothing is unsaved again.
    editor.section = structuredClone(page);
    editor.dispatchEvent(new Event('bp-agility:ops'));
    assert.equal(made.get('copy-edit').hidden, true);
    assert.equal(leave(), true);
  });
}

test('Load the newer version ends the warning and hides Copy my edit', async (t) => {
  const { editor, fetch, made, leave, initial } = await refused(t, 'reset');
  const edited = structuredClone(editor.section);
  edited.blocks[1].text = 'Typed after the refusal';
  editor.section = edited;
  editor.dispatchEvent(new Event('bp-agility:ops'));
  assert.equal(leave(), false);
  fetch.mock.mockImplementationOnce(async () => Response.json({ section: initial.section, rev: '5' }));
  editor.focusBlock = () => true;
  made.get('load-newer').dispatchEvent(new Event('action'));
  made.get('dialog').dispatchEvent(new CustomEvent('openchange', { detail: { value: false, returnValue: 'load' } }));
  await setImmediate();
  await setImmediate();
  assert.equal(editor.rev, '5');
  assert.equal(editor.hasAttribute('draft-unsaved'), false);
  assert.equal(made.get('copy-edit').hidden, true);
  assert.equal(leave(), true, 'nothing is unsaved after Load');
});

test('the conflict’s buttons and its dialog’s answers wrap their words, and Escape brings Load back into view',
  async (t) => {
    const { made } = await refused(t, 'reset');
    /** @param {any} node @returns {any[]} */
    const buttons = (node) => (node.children ?? []).flatMap((kid) =>
      (kid.attributes?.get('data-slot') === 'button' ? [kid] : buttons(kid)));
    const all = [...buttons(made.get('load-newer')), ...buttons(made.get('copy-edit')), ...buttons(made.get('dialog'))];
    assert.equal(all.length, 4);
    for (const button of all) assert.match(button.attributes.get('style'), /white-space: normal/);
    const own = all.every((button) => button.attributes.get('style') === BUTTON_WRAP);
    assert.ok(own, 'button.js’s own wrap, no other');

    const [load] = buttons(made.get('load-newer'));
    const scrolled = t.mock.method(load, 'scrollIntoView');
    made.get('dialog').dispatchEvent(new CustomEvent('openchange', { detail: { value: false } }));
    assert.equal(load.ownerDocument.activeElement, load, 'focus is back on Load');
    assert.deepEqual(scrolled.mock.calls.at(-1)?.arguments, [{ block: 'nearest', inline: 'nearest' }]);
  });
