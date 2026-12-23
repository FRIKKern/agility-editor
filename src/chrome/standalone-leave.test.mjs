// Leaving Agility's own page warns from the moment a change is sent until the server has confirmed it. The browser asks
// the page the same question, `beforeunload`, for closing the tab, a reload and any other address, and the page has no
// navigation of its own: Live page opens in a new tab. scripts/dev-save-leave.test.mjs asks it in a real browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { madeParts, pressReset, standaloneFixture as fixture } from '../../test-support/standalone-shell.mjs';
import { bootStandalone } from './standalone-shell.js';

async function open(t) {
  const parts = fixture(t), { doc, editor, elements, initial, fetch } = parts;
  const made = madeParts(doc);
  editor.focusBlock = () => true;
  await bootStandalone(editor);
  const status = elements.get('draft-error');
  /** @type {string[]} */ const said = [];
  let text = '';
  Object.defineProperty(status, 'textContent', { get: () => text, set(next) { said.push(next); text = next; } });
  return {
    ...parts, made, status, said,
    warns: () => !doc.defaultView.dispatchEvent(new Event('beforeunload', { cancelable: true })),
    /** The next request waits; the returned function answers it, or loses it when given nothing. */
    hold() {
      /** @type {(answer?: Response) => void} */ let release;
      const answer = new Promise((resolve) => { release = resolve; });
      fetch.mock.mockImplementationOnce(async () => {
        const got = await answer;
        if (!got) throw new TypeError('Failed to fetch');
        return got;
      });
      return async (/** @type {Response} */ got = undefined) => { release(got); await setImmediate(); };
    },
    edit(heading = 'Typed here') {
      editor.section = structuredClone(initial.section);
      editor.section.blocks[0].heading = heading;
      editor.dispatchEvent(new Event('bp-agility:ops'));
    },
    saved: (rev = '2') => Response.json({ section: structuredClone(editor.section), rev }),
  };
}

test('a save that is not answered yet warns, and one that is confirmed does not', async (t) => {
  const { warns, hold, edit, saved, said, status } = await open(t);
  assert.equal(warns(), false, 'nothing is changed');
  const answer = hold();
  edit();
  assert.equal(warns(), true, 'from the moment it is sent');
  await setImmediate();
  assert.equal(warns(), true);
  assert.equal(status.textContent, 'Saving…');
  assert.deepEqual(said.filter((text) => text.startsWith('Saved')), [], 'nobody has confirmed it');
  await answer(saved());
  assert.equal(warns(), false);
  assert.equal(status.textContent, '');
});

/** @type {[string, () => Response | undefined][]} */ const failures = [
  ['offline', () => undefined],
  ...[500, 413, 400].map((status) => /** @type {[string, () => Response]} */ ([`answered ${status}`,
    () => Response.json({ error: 'No.' }, { status })])),
];
for (const [name, failure] of failures) test(`a save ${name} warns until a later save is confirmed`, async (t) => {
  const { warns, hold, edit, saved, said, status, elements } = await open(t);
  const answer = hold();
  edit();
  assert.equal(warns(), true);
  await answer(failure());
  assert.match(status.textContent, /^Draft not saved\. Your edits are still here\./);
  assert.equal(warns(), true, 'it failed');
  const again = hold();
  elements.get('retry-save').dispatchEvent(new Event('action'));
  assert.equal(warns(), true, 'on its way again');
  await again(failure());
  assert.equal(warns(), true, 'it failed again');
  assert.deepEqual(said.filter((text) => text.startsWith('Saved')), []);
  // Undo is an edit too. Taking the change back is saved, and then there is nothing left to lose.
  const undone = hold();
  edit('As it was');
  await undone(saved());
  assert.equal(status.textContent, 'Saved.');
  assert.equal(warns(), false);
});

test('a save refused for a newer version warns until the author loads that version', async (t) => {
  const { warns, hold, edit, saved, made } = await open(t);
  const answer = hold();
  edit();
  assert.equal(warns(), true);
  await answer(Response.json({ error: 'Rev conflict' }, { status: 409 }));
  assert.equal(warns(), true);
  const load = hold();
  made.get('dialog').dispatchEvent(new CustomEvent('openchange', { detail: { value: false, returnValue: 'load' } }));
  assert.equal(warns(), true, 'the newer version has not come yet');
  await load(saved('5'));
  await setImmediate();
  assert.equal(warns(), false);
});

test('Reset and Undo reset warn while they are not answered, and not after', async (t) => {
  const { warns, hold, edit, elements, initial, saved } = await open(t);
  edit();
  await setImmediate();
  assert.equal(warns(), false);
  const reset = hold();
  pressReset(elements);
  assert.equal(warns(), true, 'Reset is on its way');
  await reset(Response.json({ ...initial, rev: '3' }));
  assert.equal(warns(), false);
  const lost = hold();
  elements.get('undo-reset').dispatchEvent(new Event('action'));
  assert.equal(warns(), true, 'Undo reset is on its way');
  await lost();
  assert.equal(warns(), true, 'there was no answer, so it may be stored');
  // Pressed again, the page is read first: it is as Reset left it, so Undo reset is sent once more.
  const read = hold();
  elements.get('undo-reset').dispatchEvent(new Event('action'));
  assert.equal(warns(), true);
  await read(Response.json({ ...initial, rev: '3' }));
  await setImmediate();
  assert.equal(warns(), false);
});

test('loading the newer version after a refused Reset never warns: nothing is unsaved', async (t) => {
  const { warns, hold, elements, made, saved } = await open(t);
  const reset = hold();
  pressReset(elements);
  await reset(Response.json({ error: 'Rev conflict' }, { status: 409 }));
  assert.equal(warns(), false);
  const load = hold();
  made.get('load-newer').dispatchEvent(new Event('action'));
  assert.equal(warns(), false);
  await load(saved('5'));
  assert.equal(warns(), false);
});
