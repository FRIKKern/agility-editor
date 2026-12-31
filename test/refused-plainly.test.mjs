// A step that contract 0.2 has no way to store, or to take back, is refused in words an author can read. The app gets
// the same words, the code it had before, and the technical text beside them.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { app, page } from '../test-support/core-app.mjs';

const SAID = 'This can’t be done here. The page is unchanged.';
const TECHNICAL = 'Core cannot represent this patch or its inverse as JSON';
const HEADING = { type: 'heading', level: 2, heading: 'Words' };
const bar = (/** @type {any} */ el) => el.querySelector('[data-slot=agility-key-note]')?.textContent;
/** What an app can do instead comes after the technical text (refusal-says-instead.test.mjs). @param {any[]} errors */
const plain = (errors) => deepEqual(errors.map(({ code, message, technical, retryable }) =>
  ({ code, message, technical: technical.split('. Instead, ')[0], retryable })),
[{ code: 'patch', message: SAID, technical: TECHNICAL, retryable: false }]);

for (const [what, block, set] of /** @type {[string, any, any][]} */ ([
  ['a first link target', HEADING, { anchor: 'new' }],
  ['taking a link target away', { ...HEADING, anchor: 'old' }, { anchor: undefined }],
  ['a first picture where there is a label', { type: 'figure', caption: '', label: 'Pier' }, { src: '/favicon.svg' }],
  ['first words where they are a title', { type: 'quote', title: 'Older' }, { text: 'New' }],
])) {
  test(`${what} is refused in plain words, with the technical text beside them`, () => {
    const start = page(block), { el, errors, host } = app(start);
    equal(el.apply({ op: 'patch-block', id: 'p1', set }), false);
    plain(errors);
    deepEqual([el.section, host.sent], [start, []]);
  });
}

for (const side of /** @type {const} */ (['undo', 'redo'])) {
  test(`${side} of a step from contract 0.1 is refused in the same words, also in the bar`, async () => {
    const { el, errors, host } = app(page(HEADING), '0.1'), { accept } = el;
    el.accept = null;
    ok(el.apply({ op: 'patch-block', id: 'p1', set: { anchor: 'new' } }));
    if (side === 'redo') ok(el.undo());
    const before = el.section;
    el.contract = '0.2';
    el.accept = accept;
    equal(el[side](), false);
    await setImmediate();
    plain(errors);
    equal(bar(el), SAID);
    deepEqual([el.section, host.sent], [before, []]);
  });
}

test('an app that says no is given its own words back, and no technical text', async () => {
  const { el, errors } = app(page(HEADING));
  el.accept = async () => { throw { code: 'conflict', message: 'No room', technical: 'mine' }; };
  ok(el.apply({ op: 'patch-block', id: 'p1', set: { heading: 'New' } }));
  await setImmediate();
  deepEqual([errors.length, errors[0].message, 'technical' in errors[0]], [1, 'No room', false]);
});
