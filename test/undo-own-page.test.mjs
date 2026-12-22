// Undo after a reload takes back only what was done to this very page: the same page, with the same content, as when
// the steps were kept (docs/TEXT-OWNER.md, rules 4 and 6). Every other page starts over, and the browser lets go of
// the author's words then. Nobody else is blamed for what this tab did itself.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openReloadTab } from '../test-support/reload-tab.mjs';

const NOTE = 'Undo starts over: the page was changed outside this tab since your last edit here.';
const NONE = { undo: 0, redo: 0 };
const EMPTY = '{}';
/** Another page's words. @param {string} heading */
const words = (heading) => (/** @type {any} */ page) => {
  const [block] = (page.section ?? page.sections[0]).blocks;
  block['heading' in block ? 'heading' : 'text'] = heading;
};

/** A tab with two saved edits. @param {import('node:test').TestContext} t @param {{ barkpark?: boolean }} [on] */
async function edited(t, on) {
  const tab = await openReloadTab(t, on);
  const next = async (/** @type {string} */ heading) => {
    const { rev } = await tab.draft();
    tab.edit(heading);
    await tab.saved(on?.barkpark ? `${rev}a` : String(Number(rev) + 1));
  };
  await next('One');
  await next('Two');
  return tab;
}
/** @typedef {Awaited<ReturnType<typeof openReloadTab>>} Tab */

/** What is offered, what is said of it, and whether Undo leaves the page and the server alone.
 * @param {Tab} tab @param {{ note?: string, heading: string }} is */
async function startsOver(tab, { note = '', heading }) {
  assert.deepEqual(tab.state(), { note, error: '', ...NONE });
  assert.equal(tab.kept(), EMPTY, 'the browser keeps none of the words');
  const before = await tab.draft();
  assert.deepEqual([tab.editor.undo(), tab.editor.redo()], [false, false]);
  assert.equal(tab.heading(), heading);
  assert.deepEqual(await tab.draft(), before);
}
/** The steps are here, and the last one goes back to `to`. @param {Tab} tab @param {number} undo @param {string} to */
async function goesOn(tab, undo, to) {
  assert.deepEqual(tab.state(), { note: '', error: '', undo, redo: 0 });
  const before = tab.heard;
  assert.equal(tab.editor.undo(), true);
  await tab.saved(/^\d+$/.test(before) ? String(Number(before) + 1) : `${before}a`);
  const { section, sections } = await tab.draft();
  assert.equal((section ?? sections[0]).blocks[0].heading ?? (section ?? sections[0]).blocks[0].text, to);
}

/** Each is a way for a tab with two edits, "One" and "Two", to come to a page that isn't the one it kept steps for.
 * @type {Record<string, { on?: { barkpark: boolean }, note?: string, heading: string,
 *   run: (tab: Tab) => Promise<unknown> }>} */
const OVER = {
  'another page at the same address and revision': { note: NOTE, heading: 'Harbour', async run(tab) {
    await tab.restart(3, words('Harbour'));
    await tab.reload();
  } },
  'another page at the same revision, with a save on its way': { note: NOTE, heading: 'Harbour', async run(tab) {
    const sent = tab.loseSave();
    tab.edit('Three');
    await sent;
    await tab.restart(3, words('Harbour'));
    await tab.reload();
  } },
  'another page at the next revision, with a save on its way': { note: NOTE, heading: 'Harbour', async run(tab) {
    const sent = tab.loseSave();
    tab.edit('Three');
    await sent;
    await tab.restart(4, words('Harbour'));
    await tab.reload();
  } },
  'the server started over with its first page': { note: NOTE, heading: 'Welcome', async run(tab) {
    await tab.restart(1, () => {});
    await tab.reload();
  } },
  'the same words, but other fields': { note: NOTE, heading: 'Two', async run(tab) {
    const { section } = await tab.draft();
    await tab.restart(3, (page) => {
      page.section = section;
      page.fields = [{ name: 'lead', title: 'Lead', type: 'string' }];
    });
    await tab.reload();
  } },
  'the same words, but another value in a field': { note: NOTE, heading: 'Two', async run(tab) {
    const { section } = await tab.draft();
    await tab.restart(3, (page) => { page.section = section; page.values = { lead: 'Theirs' }; });
    await tab.reload();
  } },
  'a duplicated tab, after the first one went on': { note: NOTE, heading: 'Three', async run(tab) {
    const kept = tab.kept();
    tab.edit('Three');
    await tab.saved('4');
    await tab.duplicate(kept);
  } },
  'the next user of the tab, who opens the page anew': { heading: 'Two', run: (tab) => tab.visit() },
  'the next user of the tab, after a save without an answer': { heading: 'Three', async run(tab) {
    const stored = tab.holdAnswer();
    tab.edit('Three');
    await stored;
    await tab.visit();
  } },
  'a save refused for someone else’s version': { note: NOTE, heading: 'Theirs', async run(tab) {
    await tab.elsewhere(words('Theirs'));
    tab.edit('Mine');
    await tab.says(/changed somewhere else/);
    assert.doesNotMatch(tab.kept(), /Mine/, 'what was refused is not kept');
    await tab.reload();
  } },
  'the newer version, loaded after a refused save': { heading: 'Theirs', async run(tab) {
    await tab.elsewhere(words('Theirs'));
    tab.edit('Mine');
    await tab.says(/changed somewhere else/);
    tab.load();
    await tab.saved('4');
    assert.equal(tab.kept(), EMPTY, 'from the moment it is loaded');
    await tab.reload();
  } },
  'a Reset that was stored, and a reload before its answer': { heading: 'Welcome', async run(tab) {
    const stored = tab.holdAnswer();
    tab.reset();
    assert.equal(await stored, 200);
    await tab.reload();
  } },
  'a Reset whose answer was lost, and then an edit': { heading: 'Welcome', async run(tab) {
    const stored = tab.cutAnswer();
    tab.reset();
    assert.equal(await stored, 200);
    await tab.says(/Could not reset/);
    tab.edit('Three');
    await tab.says(/changed somewhere else/);
    await tab.reload();
  } },
  'a Reset that was stored, and then someone else’s change': { note: NOTE, heading: 'Theirs', async run(tab) {
    const stored = tab.holdAnswer();
    tab.reset();
    await stored;
    await tab.elsewhere(words('Theirs'));
    await tab.reload();
  } },
  'a Reset refused for someone else’s version': { note: NOTE, heading: 'Theirs', async run(tab) {
    await tab.elsewhere(words('Theirs'));
    tab.reset();
    await tab.says(/wasn’t reset/);
    await tab.reload();
  } },
  'an Undo reset refused for someone else’s version': { heading: 'Theirs', async run(tab) {
    tab.reset();
    await tab.saved('4');
    await tab.elsewhere(words('Theirs'));
    tab.undoReset();
    await tab.says(/can’t be undone/);
    tab.load();
    await tab.saved('5');
    await tab.reload();
  } },
  'an Undo reset that was stored, and a reload before its answer': { heading: 'Two', async run(tab) {
    tab.reset();
    await tab.saved('4');
    assert.equal(tab.kept(), EMPTY);
    const stored = tab.holdAnswer();
    tab.undoReset();
    assert.equal(await stored, 200);
    await tab.reload();
  } },
  'Barkpark: someone else’s version': { on: { barkpark: true }, note: NOTE, heading: 'Theirs', async run(tab) {
    await tab.elsewhere(words('Theirs'));
    await tab.reload();
  } },
  'Barkpark: someone else’s version after a save without an answer': { on: { barkpark: true }, note: NOTE,
    heading: 'Theirs', async run(tab) {
      const stored = tab.holdAnswer();
      tab.edit('Three');
      await stored;
      await tab.elsewhere(words('Theirs'));
      await tab.reload();
    } },
  'Barkpark: the next user of the tab': { on: { barkpark: true }, heading: 'Two', run: (tab) => tab.visit() },
};
for (const [what, { on, run, ...is }] of Object.entries(OVER)) test(`starts over: ${what}`, async (t) => {
  const tab = await edited(t, on);
  await run(tab);
  await startsOver(tab, is);
});

/** Each leaves the tab at the very page its steps were made on: how many there are, and what Undo goes back to.
 * @type {Record<string, { on?: { barkpark: boolean }, undo: number, to: string,
 *   run: (tab: Tab) => Promise<unknown> }>} */
const ON = {
  'a reload': { undo: 2, to: 'One', run: (tab) => tab.reload() },
  'another page and Back': { undo: 2, to: 'One', run: (tab) => tab.back() },
  'a duplicated tab at the same page': { undo: 2, to: 'One', run: (tab) => tab.duplicate(tab.kept()) },
  'a save too large to send': { undo: 2, to: 'One', async run(tab) {
    const kept = tab.kept();
    tab.edit('x'.repeat(1_100_000));
    await tab.says(/not saved/);
    assert.equal(tab.kept(), kept, 'what was never sent is not kept');
    await tab.reload();
  } },
  'a save the server refused': { undo: 2, to: 'One', async run(tab) {
    const refused = tab.refuse(400);
    tab.edit('Three');
    await refused;
    await tab.says(/not saved/);
    await tab.reload();
  } },
  'a save whose answer was lost': { undo: 3, to: 'Two', async run(tab) {
    const stored = tab.cutAnswer();
    tab.edit('Three');
    assert.equal(await stored, 200);
    await tab.says(/not saved/);
    await tab.reload();
  } },
  'a save whose answer was lost, and one more that is refused for it': { undo: 3, to: 'Two', async run(tab) {
    const stored = tab.cutAnswer();
    tab.edit('Three');
    await stored;
    await tab.says(/not saved/);
    tab.edit('Four');
    await tab.says(/changed somewhere else/);
    await tab.reload();
  } },
  'a new field, in a save without an answer': { undo: 3, to: 'Two', async run(tab) {
    const stored = tab.holdAnswer();
    tab.bind();
    assert.equal(await stored, 200);
    await tab.reload();
  } },
  'a Reset that never got there': { undo: 2, to: 'One', async run(tab) {
    const sent = tab.loseSave();
    tab.reset();
    await sent;
    await tab.reload();
  } },
  'a Reset the server failed at': { undo: 2, to: 'One', async run(tab) {
    const failed = tab.refuse(500);
    tab.reset();
    await failed;
    await tab.says(/Could not reset/);
    await tab.reload();
  } },
  'Barkpark: a reload': { on: { barkpark: true }, undo: 2, to: 'One', run: (tab) => tab.reload() },
  'Barkpark: a save without an answer': { on: { barkpark: true }, undo: 3, to: 'Two', async run(tab) {
    const stored = tab.holdAnswer();
    tab.edit('Three');
    assert.equal(await stored, 200);
    await tab.reload();
  } },
  'Barkpark: a save that never got there': { on: { barkpark: true }, undo: 2, to: 'One', async run(tab) {
    const sent = tab.loseSave();
    tab.edit('Three');
    await sent;
    await tab.reload();
  } },
};
for (const [what, { on, run, undo, to }] of Object.entries(ON)) test(`goes on: ${what}`, async (t) => {
  const tab = await edited(t, on);
  await run(tab);
  await goesOn(tab, undo, to);
});

test('a first edit that is refused, and then a reload, says nothing: no steps were kept', async (t) => {
  const tab = await openReloadTab(t);
  const heading = 'Theirs';
  await tab.elsewhere(words(heading));
  tab.edit('Mine');
  await tab.says(/changed somewhere else/);
  await tab.reload();
  await startsOver(tab, { heading });
});

test('an agent’s step is kept through a reload like the author’s own', async (t) => {
  const tab = await openReloadTab(t, { agent: { name: 'agent', token: 'test-only' } });
  tab.edit('One');
  await tab.saved('2');
  await tab.agentWrites('From an agent');
  await tab.reload();
  assert.deepEqual(tab.state(), { note: '', error: '', undo: 2, redo: 0 });
  await goesOn(tab, 2, 'One');
});

test('a reload while a second save waits for the first one’s lost answer blames nobody', async (t) => {
  const tab = await edited(t);
  const stored = tab.cutAnswer();
  tab.edit('Three');
  await stored;
  await tab.says(/not saved/);
  const sent = tab.loseSave();
  tab.edit('Four');
  await sent;
  await tab.reload();
  await startsOver(tab, { heading: 'Three' });
});
