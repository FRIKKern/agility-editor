// Until the page has come the editor says that it is on its way (save-lock.js), so nobody is told that it is read-only.
// One that couldn't be loaded stays read-only.
import { deepEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { standaloneFixture } from '../../test-support/standalone-shell.mjs';
import { bootStandalone } from './standalone-shell.js';

for (const comes of [true, false]) {
  test(`the first load is waited for, and is over when it ${comes ? 'has come' : 'can’t be loaded'}`, async (t) => {
    const { editor, initial, fetch } = standaloneFixture(t);
    /** @type {(answer: Response) => void} */ let answer = () => {};
    fetch.mock.mockImplementationOnce(() => new Promise((done) => { answer = done; }));
    const booted = bootStandalone(editor), now = () => [editor.getAttribute('draft-saving'), editor.readOnly];
    deepEqual(now(), ['load', true]);
    answer(comes ? Response.json(initial) : Response.json({ error: 'No.' }, { status: 500 }));
    await booted;
    deepEqual(now(), [null, !comes]);
  });
}
