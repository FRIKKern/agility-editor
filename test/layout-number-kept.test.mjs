// What an app's own code does with a number typed under Layout that isn't applied (docs/TEXT-OWNER.md, rule 5).
// `reopen()` is refused and applies nothing, as it may come while the author is still typing. `setViewport()` to the
// other view does as when the author changes the view: a number that can be used goes in, and another is named.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { document, Event, mountPanel } from '../test-support/publish-panel.mjs';

const SAVE = 'Save your changes before reopening.';
const APPLY = 'Apply the numbers you typed under Layout, or put the old ones back. Then reopen.';
/** For a number that can't be used. */
const CORRECT = 'Correct and apply the numbers you typed under Layout, or put the old ones back. Then reopen.';

/** An app with Layout open on the paragraph. @param {any} t */
async function open(t) {
  const { app, server, write } = await mountPanel(t), root = app.editor.parentElement;
  app.editor.focusBlock('p1');
  await pause(5);
  root.querySelector('ui-button[aria-label="Layout"] [data-slot=button]').click();
  await pause(5);
  const span = () => root.querySelector('[data-slot=agility-place-inspector] [name=colSpan]');
  return { app, server, write, span, was: span().value,
    page: () => JSON.stringify(app.editor.section),
    said: () => root.querySelector('[data-slot=agility-said-line]')?.textContent ?? '',
    async number(/** @type {string} */ value) {
      span().focus();
      span().value = value;
      span().dispatchEvent(new Event('input', { bubbles: true }));
      await pause(5);
    } };
}

for (const value of ['0', '9', '']) {
  test(`reopen() is refused while “${value}” is typed, and nothing is applied`, async (t) => {
    const me = await open(t), was = me.page();
    await me.number(value);
    await assert.rejects(me.app.reopen(), { message: value === '9' ? APPLY : CORRECT });
    assert.deepEqual([me.span().value, me.page(), me.app.dirty, me.app.unsaved], [value, was, false, true]);
    assert.equal(document.activeElement, me.span());
    await me.number(me.was);
    await me.app.reopen();
  });
}

test('a number typed while the page is fetched stops the reopen', async (t) => {
  const me = await open(t);
  const opening = me.app.reopen();
  opening.catch(() => {});
  me.span().value = '0';
  me.span().dispatchEvent(new Event('input', { bubbles: true }));
  await assert.rejects(opening, { message: CORRECT });
  assert.equal(me.span().value, '0');
});

test('with an edit beside the number, the app is told to save, and then of the number', async (t) => {
  const me = await open(t);
  await me.write('Mine');
  await me.number('0');
  await assert.rejects(me.app.reopen(), { message: SAVE });
  await me.app.save();
  await assert.rejects(me.app.reopen(), { message: CORRECT });
  assert.equal(me.span().value, '0');
});

test('a number typed before the app locks the page stops the reopen', async (t) => {
  const me = await open(t);
  await me.number('9');
  me.app.editor.readOnly = true;
  await pause(5);
  await assert.rejects(me.app.reopen(), { message: APPLY });
  assert.equal(me.span().value, '9');
});

test('with `discard` the page is opened again, and the number goes', async (t) => {
  const me = await open(t), was = me.page();
  await me.number('9');
  const { discarded } = await me.app.reopen({ discard: true });
  assert.equal(JSON.stringify(discarded.section), was, 'the number isn’t in it');
  assert.deepEqual([me.page(), me.app.unsaved], [was, false]);
});

/** How many columns the paragraph has in Wide. @param {any} app */
function width(app) {
  const [, from,, to] = app.editor.section.layout.frames.wide.places.p1.area;
  return to - from;
}

test('setViewport() to the other view puts a number that can be used in the page, as one step', async (t) => {
  const me = await open(t), was = me.page(), compact = JSON.stringify(me.app.editor.section.layout.frames.compact);
  await me.number('9');
  assert.equal(me.app.setViewport('compact'), true);
  await pause(20);
  assert.deepEqual([me.app.editor.frame, width(me.app), me.app.dirty], ['compact', 9, true]);
  assert.equal(JSON.stringify(me.app.editor.section.layout.frames.compact), compact, 'the other view is as it was');
  assert.equal(me.said().includes('Not applied'), false);
  me.app.undo();
  assert.deepEqual([me.page(), me.app.dirty], [was, false], 'one step');
});

test('setViewport() to the other view names a number that can’t be used', async (t) => {
  const me = await open(t), was = me.page();
  await me.number('0');
  assert.equal(me.app.setViewport('compact'), true);
  await pause(20);
  assert.equal(me.said().split('Not applied on “').length, 2, me.said());
  assert.match(me.said(), /Column span 0/);
  assert.deepEqual([me.page(), me.app.unsaved], [was, false]);
});

for (const value of ['0', '9']) {
  test(`setViewport() that doesn’t change the view leaves “${value}” alone`, async (t) => {
    const me = await open(t), was = me.page();
    await me.number(value);
    for (const [size, taken] of /** @type {const} */ ([['wide', true], [1440, true], [-5, false], ['huge', false]])) {
      assert.equal(me.app.setViewport(size), taken, String(size));
      await pause(20);
      assert.deepEqual([me.span().value, me.page(), me.said().includes('Not applied')], [value, was, false], `${size}`);
    }
  });
}
