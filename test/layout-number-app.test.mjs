// A number typed under Layout in an app and not applied (docs/TEXT-OWNER.md, rule 5): the app hears when it comes and
// goes, a save neither takes it nor is sent again for it, and publishing stops for it with a sentence of its own, that
// never asks for a save.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { mountAgilityEditor } from '@agility/editor';
import { service } from '../test-support/field-flow-service.mjs';
import { document, Event, HTMLElement, mountPanel, MutationObserver, SEND, STEP } from '../test-support/publish-panel.mjs';

const { KeyboardEvent } = document.defaultView;
const NUMBERS = 'Apply the numbers you typed under Layout, or put the old ones back. Then publish.';
const LOCKED = 'This page can’t be edited now, so it can’t be published from here either.';
const SAVE = 'Save your changes first, then publish.', CHECK = 'Check the page first, then publish.';

/** The author's hands in Layout, and what the app is told. @param {any} app */
function hands(app) {
  const root = app.editor.parentElement;
  const span = () => root.querySelector('[data-slot=agility-place-inspector] [name=colSpan]');
  /** @type {boolean[]} */ const told = [];
  app.editor.addEventListener('bp-agility:unsaved', () => told.push(app.unsaved));
  const choose = async (/** @type {string} */ id) => { app.editor.focusBlock(id); await pause(5); };
  const click = async (/** @type {string} */ label) => {
    root.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`).click();
    await pause(5);
  };
  return { span, choose, click,
    /** What the app has been told since it was last asked. */ told: () => told.splice(0),
    async number(/** @type {string} */ value) {
      span().focus();
      span().value = value;
      span().dispatchEvent(new Event('input', { bubbles: true }));
      await pause(5);
    },
    async escape() {
      span().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await pause(5);
    } };
}
/** Presses Publish now after the step before it, and types a number before Barkpark has answered. @param {any} it */
async function numberMeanwhile({ press, server, number, status }, then = () => {}) {
  /** @type {any} */ let go;
  const held = new Promise((done) => { go = done; });
  server.hooks.before = async (/** @type {any} */ call) => { if (call.kind === 'publish') await held; };
  const pressed = press(SEND);
  await number('0');
  then();
  assert.equal(status.textContent, 'Publishing…');
  server.hooks.before = null;
  go();
  await pressed;
  await pause(20);
}
/** An app with its publish panel, and Layout open on the paragraph. @param {any} t */
async function open(t) {
  const it = await mountPanel(t), me = hands(it.app);
  await me.choose('p1');
  await me.click('Layout');
  me.told();
  return { ...it, ...me, was: me.span().value, says: () => it.status.textContent,
    refused: () => it.app.reviewPublish().then(() => assert.fail('it went through'),
      (/** @type {any} */ { reason, message }) => [reason, message]) };
}

test('an edit and a number: the save takes the edit, and the number is what is left', async (t) => {
  const { app, write, number, escape, told, says } = await open(t);
  await write('Mine');
  await pause(5);
  assert.deepEqual([told(), says()], [[true], SAVE]);
  await number('0');
  assert.deepEqual([told(), says()], [[true], NUMBERS], 'it is told of, though the page was unsaved already');
  await app.save();
  await pause(5);
  assert.deepEqual([app.dirty, app.typing, app.unsaved, told(), says()], [false, false, true, [true], NUMBERS],
    'it is told that the edit is saved, so that the next edit is told of too');
  await escape();
  assert.deepEqual([app.unsaved, told(), says()], [false, [false], CHECK]);
});

test('an edit and a number: with the number gone, what is left is to save', async (t) => {
  const { app, write, number, was, told, says } = await open(t);
  await write('Mine');
  await number('0');
  told();
  await number(was);
  assert.deepEqual([app.unsaved, told(), says()], [true, [true], SAVE]);
  await app.save();
  assert.deepEqual([app.unsaved, told(), says()], [false, [false], CHECK]);
});

/** An app that saves by itself, as docs/SDK.md allows. @param {any} app */
function autosave(app) {
  app.editor.addEventListener('bp-agility:unsaved', async () => { while (app.dirty) await app.save(); });
}
/** @param {any} server */
const saves = (server) => server.kinds().filter((/** @type {string} */ kind) => kind === 'save').length;
/** @param {any} app @param {string} text */
const edit = (app, text) => assert.ok(app.editor.apply({ op: 'patch-block', id: 'p1', set: { text } }, 'Edited'));

test('a number, and then an edit in the panel: an app that saves by itself saves it', async (t) => {
  const { app, server, number, click, told } = await open(t);
  autosave(app);
  await number('0');
  await click('Layout');
  assert.deepEqual([told(), saves(server)], [[true], 0], 'a save doesn’t help the number');
  await click('Lead paragraph');
  await pause(20);
  assert.deepEqual([told(), saves(server), app.dirty, app.unsaved], [[true, true], 1, false, true]);
});

test('a number, and then three edits: each is saved, and each is told of once', async (t) => {
  const { app, server, number, escape, told } = await open(t);
  autosave(app);
  await number('0');
  told();
  for (const [at, text] of ['One', 'Two', 'Three'].entries()) {
    edit(app, text);
    assert.deepEqual(told(), [true], `${text} is told of in the same step`);
    await pause(20);
    assert.deepEqual([saves(server), app.dirty, told()], [at + 1, false, [true]], `${text} is saved`);
  }
  await escape();
  assert.deepEqual([app.unsaved, told(), saves(server)], [false, [false], 3]);
});

test('a number from its first key to its end: the app is told once at each turn, and of nothing else', async (t) => {
  const { app, server, number, click, told } = await open(t);
  await number('0');
  assert.deepEqual(told(), [true], 'the first number');
  await number('');
  assert.deepEqual(told(), [], 'the same field');
  edit(app, 'One');
  edit(app, 'Two');
  await pause(5);
  assert.deepEqual(told(), [true], 'two edits, and no save between them');
  server.hooks.answer = async () => Response.json({ error: { message: 'No room' } }, { status: 422 });
  await assert.rejects(app.save());
  await pause(5);
  assert.deepEqual([app.dirty, told()], [true, []], 'a save that is refused');
  server.hooks.answer = null;
  for (const locked of [true, false]) {
    app.editor.readOnly = locked;
    await pause(5);
    assert.deepEqual([app.unsaved, told()], [true, []], `locked: ${locked}`);
  }
  await app.save();
  await pause(5);
  assert.deepEqual([app.dirty, told()], [false, [true]], 'the edit is saved');
  await number('9');
  assert.deepEqual(told(), [], 'one that can be used');
  await click('Apply layout');
  assert.deepEqual([app.dirty, told()], [true, [true]], 'the number is in the page: one turn');
  await app.save();
  await pause(5);
  assert.deepEqual([app.unsaved, told()], [false, [false]], 'all is saved');
  await number('0');
  edit(app, 'Three');
  told();
  await app.reopen({ discard: true });
  await pause(5);
  assert.deepEqual([app.unsaved, told()], [false, [false]], 'both go in one step');
});

test('two saves during one, with a number typed: nothing is sent again', async (t) => {
  const server = service(), host = document.body.appendChild(document.createElement('div'));
  /** @type {(() => void)[]} */ const held = [];
  const request = async (/** @type {any} */ url, /** @type {any} */ init) => {
    const answer = await server.options.request(url, init);
    if (init.method !== 'GET') await new Promise((done) => { held.push(() => done(undefined)); });
    return answer;
  };
  const app = /** @type {any} */ (await mountAgilityEditor(host, { barkpark: { ...server.options, request } }));
  t.after(() => { app.destroy(); host.remove(); });
  const { choose, number } = hands(app);
  await choose('p1');
  assert.ok(app.editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Mine' } }, 'Edited'));
  const first = app.save();
  await number('0');
  const both = [app.save(), app.save()];
  while (!held.length) await pause(1);
  held.shift()?.();
  await first;
  await pause(20);
  assert.deepEqual([server.posts.length, held.length], [1, 0]);
  await Promise.all(both);
  assert.deepEqual([app.dirty, app.unsaved], [false, true]);
});

test('a number stops publishing, and Escape frees it', async (t) => {
  const { server, number, escape, says, buttons, refused } = await open(t);
  assert.deepEqual(buttons(), [STEP]);
  for (const value of ['0', '9']) {
    await number(value);
    assert.deepEqual([says(), buttons()], [NUMBERS, []], value);
    assert.deepEqual(await refused(), ['unsaved', `Nothing was published. ${NUMBERS}`]);
    await escape();
    assert.deepEqual(buttons(), [STEP]);
  }
  assert.equal(server.sent().length, 0);
});

test('a number stops publishing, and Apply frees it, once it is saved and checked', async (t) => {
  const { app, check, number, click, says, buttons } = await open(t);
  await number('9');
  assert.equal(says(), NUMBERS);
  await click('Apply layout');
  assert.equal(says(), SAVE, 'now a save helps');
  await app.save();
  assert.deepEqual([app.unsaved, says()], [false, CHECK]);
  check();
  await pause(5);
  assert.deepEqual(buttons(), [STEP]);
});

test('a number typed after the step before publishing: nobody is told to save it', async (t) => {
  const it = await open(t), { app, says } = it;
  await it.press(STEP);
  await numberMeanwhile(it);
  assert.equal(says(), `The version you published is public. What you have written since isn’t. ${NUMBERS}`);
  assert.equal(app.publishLanded, true);
});

test('a number and a lock after the step before publishing: nobody is told to save, or to apply it', async (t) => {
  const it = await open(t), { app, says } = it;
  await it.press(STEP);
  await numberMeanwhile(it, () => { app.editor.readOnly = true; });
  assert.equal(says(), `The version you published is public. What you have written since isn’t. ${LOCKED}`);
});

test('a review that is out of date, and a number: the panel names the number, not a save', async (t) => {
  const it = await open(t), { says, server } = it;
  await it.press(STEP);
  server.state.minutes += 31;
  await numberMeanwhile(it);
  assert.equal(says(), 'Nothing was published. The page changed, or more than 30 minutes went by. '
    + `Look it over again, then publish. ${NUMBERS}`);
});

test('on a locked page nobody can apply the number: that is said, and it still counts', async (t) => {
  const { app, write, number, refused } = await open(t);
  await write('Mine');
  await number('9');
  app.editor.readOnly = true;
  await pause(5);
  assert.deepEqual([app.unsaved, app.publishBlock], [true, LOCKED]);
  assert.deepEqual(await refused(), ['unchecked', `Nothing was published. ${LOCKED}`]);
  app.editor.readOnly = false;
  await pause(5);
  assert.equal(app.publishBlock, NUMBERS);
});

test('Layout closed over a number: it still counts, until it is given up', async (t) => {
  const { app, number, click, span, was, says } = await open(t);
  await number('0');
  await click('Layout');
  assert.ok(span().closest('[hidden]'), 'nobody sees it');
  assert.deepEqual([app.unsaved, says()], [true, NUMBERS]);
  await click('Layout');
  await number(was);
  assert.equal(app.unsaved, false);
});

/** @type {[string, (it: any) => Promise<unknown>][]} */ const GONE = [
  ['another block is chosen', ({ choose }) => choose('h1')],
  ['the block is deleted', async ({ app }) => {
    assert.ok(app.editor.apply({ op: 'remove-block', section: app.editor.section.id, id: 'p1' }, 'Deleted'));
    await app.save();
  }],
  ['the page is opened again with discard', ({ app }) => app.reopen({ discard: true })],
];
for (const [what, go] of GONE) test(`a number that can’t be used, and ${what}: nothing is unsaved`, async (t) => {
  const it = await open(t);
  await it.number('0');
  assert.equal(it.app.unsaved, true);
  it.told();
  await go(it);
  await pause(5);
  assert.deepEqual([it.app.unsaved, it.told().at(-1)], [false, false]);
});

test('nothing is left behind after destroy', async (t) => {
  /** @type {any[]} */ const watching = [];
  const { observe, disconnect } = MutationObserver.prototype;
  t.mock.method(MutationObserver.prototype, 'observe', function (/** @type {any[]} */ ...how) {
    if (how[1].attributeFilter?.join() === 'data-changed') watching.push(this);
    return observe.apply(this, /** @type {any} */ (how));
  });
  t.mock.method(MutationObserver.prototype, 'disconnect', function () {
    if (watching.includes(this)) watching.splice(watching.indexOf(this), 1);
    return disconnect.call(this);
  });
  const { app, number, span, told } = await open(t), field = span().closest('ui-field');
  assert.ok(field instanceof HTMLElement);
  assert.equal(watching.length, 1);
  await number('0');
  told();
  app.destroy();
  assert.deepEqual([app.unsaved, watching.length], [false, 0]);
  field.removeAttribute('data-changed');
  field.setAttribute('data-changed', '');
  await pause(5);
  assert.deepEqual([told(), app.unsaved], [[], false]);
});
