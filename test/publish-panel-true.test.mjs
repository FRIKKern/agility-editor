// The publish panel after something else than its own press: the page opened again, another request on its way, or a
// publish nobody confirmed that turns out to have worked. It says what is true now, and has its button when it works.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { savedDraft } from '../test-support/barkpark-publish.mjs';
import { fullPage, publishedAgain, theirDraft } from '../test-support/barkpark-rows.mjs';
import { ASK, STEP, mountPanel as mount, SEND, STOP } from '../test-support/publish-panel.mjs';

const CHECK = 'Check the page first, then publish.', DONE = 'Published. Readers see this page now.';
const NOTHING = 'Readers already see this page as it is here, so there is nothing to publish.';
/** The next publish has no answer. @param {any} server @param {boolean} [worked] */
function lose(server, worked = true) {
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.kind !== 'publish') return run();
    server.hooks.answer = null;
    if (worked) await run();
    throw new TypeError('Failed to fetch');
  };
}
/** A publish without an answer, and then Not now. @param {any} panel @param {boolean} [worked] */
async function unsure({ server, press }, worked) {
  await press(STEP);
  lose(server, worked);
  await press(SEND);
  await press('Not now');
}
/** Barkpark is away for these requests. @param {any} server @param {(call: any) => boolean} which */
function away(server, which) {
  server.hooks.answer = (/** @type {any} */ call, /** @type {any} */ run) =>
    which(call) ? new Response('', { status: 503 }) : run();
}
/** Holds the next read of the page until `go`. @param {any} server */
function holdRead(server) {
  /** @type {any} */ let go;
  const held = new Promise((done) => { go = done; });
  server.hooks.before = async (/** @type {any} */ call) => {
    if (call.kind || call.method !== 'GET') return;
    server.hooks.before = null;
    await held;
  };
  return go;
}
/** Presses the step, and lets go of what it waits for. @param {any} panel @param {() => void} go */
async function pressDuring({ press }, go, label = STEP) {
  const pressed = press(label);
  await pause(5);
  go();
  await pressed;
}

test('a page opened again with a new draft: the panel is about that draft, whatever it said before', async (t) => {
  /** @type {[string, any, (panel: any) => Promise<any>, RegExp, boolean?][]} */ const befores = [
    ['published already', { draft: null }, async () => {}, /^Readers already see this page/],
    ['published already, never checked', { draft: null }, async () => {}, /^Readers already see this page/, false],
    ['published here', {}, async ({ press }) => { await press(STEP); await press(SEND); }, /^Published\./],
    ['changed elsewhere', {}, async ({ press, server }) => {
      await press(STEP);
      server.rows.draft = theirDraft();
      await press(SEND);
    }, /Reload the page to see the newer version/],
  ];
  for (const [name, setup, before, says, checked] of befores) {
    const panel = await mount(t, setup, checked), { server, app, status, buttons, check } = panel;
    await before(panel);
    assert.match(status.textContent, says, name);
    server.rows.draft = { ...savedDraft('Written in another tab'), _rev: 'd7' };
    await app.reopen();
    assert.deepEqual([app.published, status.textContent, buttons()], [false, CHECK, []], name);
    check();
    await pause(5);
    assert.deepEqual([status.textContent, buttons()], ['This page is saved as a draft.', [STEP]], name);
  }
});

test('Ask Barkpark finds out that the publish worked: the app is told, once', async (t) => {
  const { server, app, status, buttons, press, published } = await mount(t);
  await press(STEP);
  lose(server);
  await press(SEND);
  await press('Not now');
  assert.equal(published(), 0);
  await press(ASK);
  assert.deepEqual([status.textContent, buttons(), app.published, published()], [DONE, [], true, 1]);
  assert.equal(server.sent().length, 1);
});

test('Ask Barkpark while the author writes on: only the version that was looked at is public', async (t) => {
  const { server, app, status, press, write, published } = await mount(t);
  await press(STEP);
  lose(server);
  await press(SEND);
  await press('Not now');
  server.hooks.before = async (/** @type {any} */ call) => {
    if (call.kind !== 'rows') return;
    server.hooks.before = null;
    await write('Written meanwhile');
  };
  await press(ASK);
  assert.match(status.textContent, /^The version you published is public\. What you have written since isn’t\./);
  assert.deepEqual([app.unsaved, published(), server.sent().length], [true, 1, 1]);
});

test('Ask Barkpark when the publish never arrived: the app isn’t told that it did', async (t) => {
  const { server, status, buttons, press, published } = await mount(t);
  await press(STEP);
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.kind !== 'publish') return run();
    server.hooks.answer = null;
    throw new TypeError('Failed to fetch');
  };
  await press(SEND);
  await press('Not now');
  await press(ASK);
  assert.match(status.textContent, /Barkpark hasn’t had your last publish\. It may still arrive/);
  assert.deepEqual([buttons(), published()], [[SEND, STOP], 0]);
});

test('a reopen that brings somebody else’s page, or the old one, is no publish of the author’s', async (t) => {
  const pages = /** @type {[string, any][]} */ ([['theirs', publishedAgain()], ['old', fullPage()]]);
  for (const [name, published] of pages) {
    for (const asked of [true, false]) {
      const panel = await mount(t), { server, app, status, buttons } = panel;
      await unsure(panel, false);
      Object.assign(server.rows, { published, draft: null });
      if (!asked) away(server, ({ kind }) => kind === 'rows');
      /** @type {any} */ let go;
      const held = new Promise((done) => { go = done; });
      server.hooks.before = () => held;
      const opening = app.reopen();
      await pressDuring(panel, () => { server.hooks.before = null; go(); }, ASK);
      await opening;
      assert.deepEqual([status.textContent, buttons(), app.published, app.publishLanded, panel.published()],
        [NOTHING, [], true, false, 0], `${name}, ${asked ? 'asked' : 'not asked'}`);
      assert.equal(server.sent().length, 1);
    }
  }
});

test('a reopen that finds the author’s own publish tells it once, also while Ask Barkpark waits', async (t) => {
  for (const pressed of [true, false]) {
    const panel = await mount(t), { server, app, status, buttons, published } = panel;
    await unsure(panel);
    const go = holdRead(server), opening = app.reopen();
    if (pressed) await pressDuring(panel, go, ASK); else go();
    await opening;
    assert.deepEqual([status.textContent, buttons(), app.publishLanded, published()], [DONE, [], true, 1]);
    await app.reopen();
    await pause(5);
    assert.equal(published(), 1);
  }
});

test('a Reopen that fails, or a save, finds out that the publish worked: told once, also after Undo', async (t) => {
  for (const saves of [true, false]) {
    const panel = await mount(t), { server, app, status, buttons, write, check, published } = panel;
    await unsure(panel);
    if (saves) await app.save();
    else {
      away(server, ({ kind }) => !kind);
      await assert.rejects(app.reopen());
      server.hooks.answer = null;
    }
    await pause(5);
    assert.deepEqual([status.textContent, buttons(), app.published, published()], [DONE, [], true, 1]);
    await write('More');
    app.undo();
    check();
    await pause(5);
    assert.deepEqual([status.textContent, buttons(), published()], [NOTHING, [], 1], 'never “saved as a draft”');
    await write('More');
    await app.save();
    assert.deepEqual([app.published, server.rows.draft.sections[0].blocks[1].text, published()], [false, 'More', 1]);
    assert.equal(server.sent().length, 1);
  }
});

test('a request that fails after it found the publish tells it, also when the author has written on', async (t) => {
  for (const [name, more, act, says] of /** @type {[string, string, (app: any) => Promise<any>, RegExp][]} */ ([
    ['reopen', 'More', (app) => app.reopen({ discard: true }), /^The version you published is public\./],
    ['save', '', (app) => app.save(), /^Published\. Readers see this page now\.$/]])) {
    const panel = await mount(t), { server, app, status, buttons, write, published } = panel;
    await unsure(panel);
    if (more) await write(more);
    away(server, ({ kind }) => !kind);
    await assert.rejects(act(app), name);
    assert.match(status.textContent, says, name);
    assert.deepEqual([buttons(), published(), app.publishLanded, app.unsaved], [[], 1, true, Boolean(more)], name);
    assert.equal(server.sent().length, 1);
  }
});

test('an editor that is taken away during a reopen says nothing more', async (t) => {
  const { server, app } = await mount(t), go = holdRead(server);
  let heard = 0;
  app.editor.addEventListener('bp-agility:reopen', () => { heard += 1; });
  const opening = app.reopen();
  app.destroy();
  go();
  await assert.rejects(opening, { name: 'AbortError' });
  assert.equal(heard, 0);
});

test('Ask Barkpark without an answer keeps its button, and the next press finds out', async (t) => {
  const panel = await mount(t), { server, status, buttons, press, published } = panel;
  await unsure(panel);
  away(server, ({ kind }) => kind === 'rows');
  await press(ASK);
  assert.match(status.textContent, /^It isn’t clear whether this page was published\. .*When you press again/);
  assert.deepEqual([buttons(), published()], [[ASK], 0]);
  server.hooks.answer = null;
  await press(ASK);
  assert.deepEqual([status.textContent, buttons(), published(), server.sent().length], [DONE, [], 1, 1]);
});

test('Publish… while an unchanged save is on its way waits for it, and then shows the step', async (t) => {
  const panel = await mount(t, {}), { server, app, status, buttons } = panel;
  /** @type {any} */ let go;
  const held = new Promise((done) => { go = done; });
  server.hooks.before = async (/** @type {any} */ call) => { if (!call.kind) await held; };
  const saving = app.save();
  await pressDuring(panel, () => { server.hooks.before = null; go(); });
  await saving;
  // The save gave the draft a new version, which hasn't been checked.
  assert.deepEqual([status.textContent, buttons()], [`Nothing was published. ${CHECK}`, []]);
  panel.check();
  await pause(5);
  assert.deepEqual(buttons(), [STEP], 'and the button is back with the check');
  await panel.press(STEP);
  assert.deepEqual([buttons(), server.sent()], [[SEND, STOP], []]);
});

test('Publish… while the page is opened again waits for it, and then is about the page that came', async (t) => {
  for (const changed of [false, true]) {
    const panel = await mount(t), { server, app, status, buttons, check, press } = panel;
    if (changed) server.rows.draft = { ...savedDraft('Written in another tab'), _rev: 'd7' };
    const go = holdRead(server), opening = app.reopen();
    await pressDuring(panel, go);
    await opening;
    assert.deepEqual([status.textContent, buttons()], [`Nothing was published. ${CHECK}`, []]);
    check();
    await pause(5);
    assert.deepEqual(buttons(), [STEP], 'and the button is back with the check');
    await press(STEP);
    assert.deepEqual([buttons(), server.sent()], [[SEND, STOP], []]);
  }
});

test('a publish that waits for another request is given up with its signal, and nothing is sent', async (t) => {
  const { server, app } = await mount(t), seen = await app.reviewPublish(), stop = new AbortController();
  const go = holdRead(server), opening = app.reopen(), publishing = app.publish(seen, stop.signal);
  stop.abort();
  go();
  await assert.rejects(publishing, { name: 'AbortError' });
  await opening;
  assert.deepEqual(server.sent(), []);
});

test('a publish that waits while another version is opened publishes nothing', async (t) => {
  const { server, app, check } = await mount(t), seen = await app.reviewPublish();
  server.rows.draft = { ...savedDraft('Written in another tab'), _rev: 'd7' };
  const go = holdRead(server), opening = app.reopen().then(check), publishing = app.publish(seen);
  go();
  await assert.rejects(publishing, { message: /^Nothing was published\./ });
  await opening;
  assert.deepEqual(server.sent(), []);
});

test('saves and a publish that wait for each other’s turn all get one, whatever the order', async (t) => {
  for (const order of [['save', 'look', 'write', 'save'], ['reopen', 'look', 'save'], ['look', 'save', 'look']]) {
    const { server, app, write } = await mount(t);
    const go = holdRead(server), all = [];
    server.hooks.before = ((held) => async (/** @type {any} */ call) => { await pause(2); await held?.(call); })(
      order[0] === 'reopen' ? server.hooks.before : null);
    for (const act of order) {
      if (act === 'write') await write('More');
      else all.push(act === 'save' ? app.save() : act === 'look' ? app.reviewPublish() : app.reopen());
    }
    go();
    const late = pause(3000, 'stuck', { ref: false });
    assert.notEqual(await Promise.race([Promise.allSettled(all), late]), 'stuck', order.join(', '));
    await app.save();
    assert.equal(app.unsaved, false);
    assert.deepEqual(server.sent(), []);
  }
});
