// Each start of Agility's own server has version numbers of its own, so a tab that was open through one is told of
// somebody else's page as always. A page nobody has written in is no conflict, and an edit goes on top of it.
import { deepEqual, doesNotMatch, equal, match, notEqual, ok, rejects } from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DraftConflict, draftSender } from '../src/chrome/standalone-request.js';
import { draftPayload } from '../src/model/draft-size.js';
import { again, FIRST, headingOf, other, refused } from '../test-support/other-start.mjs';
import { edited, goesOn, words } from '../test-support/own-page-undo.mjs';
import { openReloadTab } from '../test-support/reload-tab.mjs';

/** @typedef {import('../test-support/own-page-undo.mjs').Tab} Tab */
const retry = (/** @type {Tab} */ tab) =>
  tab.editor.ownerDocument.getElementById('retry-save').dispatchEvent(new Event('action'));
/** The next save is refused for a reason of the server's own. @param {Tab} tab @param {string} heading */
async function failed(tab, heading) {
  const sent = tab.refuse(500);
  tab.edit(heading);
  await sent;
  await tab.says(/not saved/);
}
/** The next save is stored, and its answer lost. @param {Tab} tab @param {string} heading */
async function unanswered(tab, heading) {
  const stored = tab.cutAnswer();
  tab.edit(heading);
  equal(await stored, 200);
  await tab.says(/not saved/);
}

for (const [what, change] of /** @type {[string, (tab: Tab) => void][]} */ ([
  ['an edit', (tab) => tab.edit('Four')], ['Retry save', retry], ['Reset', (tab) => tab.reset()],
])) test(`somebody else's page after another start is a conflict: ${what}`, async (t) => {
  const tab = await edited(t);
  if (what !== 'Reset') await failed(tab, 'Three');
  await again(tab);
  // As many changes as this tab made.
  await tab.elsewhere(words('Theirs'));
  await tab.elsewhere(words('Theirs too'));
  await refused(tab, () => change(tab));
  equal(await headingOf(tab), 'Theirs too');
});

for (const [what, lose] of /** @type {const} */ ([['refused', failed], ['stored, its answer lost', unanswered]])) {
  test(`the first save was ${what}, and the server started again: Retry save stores the words`, async (t) => {
    const tab = await openReloadTab(t), { rev } = await tab.draft();
    equal(tab.editor.rev, rev);
    await lose(tab, 'Mine');
    await again(tab);
    retry(tab);
    await tab.saved(String(Number(FIRST) + 1));
    equal(await headingOf(tab), 'Mine');
    doesNotMatch(tab.state().error, /changed somewhere else/);
    // The kept steps are for the page as it is now.
    await tab.reload();
    await goesOn(tab, 1, 'Welcome');
  });
}

for (const [what, lose] of /** @type {const} */ ([['refused', failed], ['stored, its answer lost', unanswered]])) {
  test(`a later save was ${what}, and the server started again: a conflict, and the words stay`, async (t) => {
    const tab = await edited(t);
    await lose(tab, 'Three');
    await again(tab);
    await refused(tab, () => retry(tab));
    equal(tab.heading(), 'Three');
  });
}

/** The page's own try comes at once: the clock is past its wait, and the line comes back. Nobody presses anything.
 * @param {any} t */
function ownTries(t) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  return (/** @type {Tab} */ tab) => {
    t.mock.timers.tick(5000);
    tab.editor.ownerDocument.defaultView.dispatchEvent(new Event('online'));
  };
}
/** A save fails, and so does the page's own first try. Then the server starts again.
 * @param {Tab} tab @param {(tab: Tab) => void} tryNow @param {string} heading */
async function betweenTries(tab, tryNow, heading) {
  await failed(tab, heading);
  const sent = tab.refuse(500);
  tryNow(tab);
  await sent;
  await tab.says(/tries again by itself/);
  await again(tab);
}
const theirs = (/** @type {Tab} */ tab) => tab.elsewhere(words('Theirs'));
for (const [what, open, change] of /** @type {[string, (t: any) => Promise<Tab>, (tab: Tab) => Promise<any>][]} */ ([
  ['somebody else wrote', edited, theirs],
  ['somebody else wrote, and this tab was still at the start', openReloadTab, theirs],
  ['somebody else wrote and reset, and this tab was still at the start', openReloadTab, async (tab) => {
    await theirs(tab);
    await other('/api/reset', { rev: (await tab.draft()).rev });
  }],
  ['what this tab had stored is lost', edited, async () => {}],
])) test(`the server started again between two of the page’s own tries, and ${what}: a conflict`, async (t) => {
  const tryNow = ownTries(t), tab = await open(t);
  await betweenTries(tab, tryNow, 'Mine');
  await change(tab);
  await refused(tab, () => tryNow(tab));
  equal(tab.heading(), 'Mine');
});

test('the server started again between two of the page’s own tries, and nobody has written: the words are stored',
  async (t) => {
    const tryNow = ownTries(t), tab = await openReloadTab(t);
    await betweenTries(tab, tryNow, 'Mine');
    tryNow(tab);
    await tab.saved(String(Number(FIRST) + 1));
    equal(await headingOf(tab), 'Mine');
    doesNotMatch(tab.state().error, /changed somewhere else/);
  });

test('a page put back by somebody else is theirs', async (t) => {
  const tab = await edited(t);
  await tab.elsewhere(words('Theirs'));
  await tab.elsewhere(words('Two'));
  await refused(tab, () => tab.edit('Three'));
});

test('a page put back by somebody else after a lost answer is theirs', async (t) => {
  const tab = await edited(t);
  await unanswered(tab, 'Three');
  await tab.elsewhere(words('Two'));
  await refused(tab, () => tab.edit('Four'));
});

test('Undo reset after another start brings the page back', async (t) => {
  const tab = await edited(t);
  tab.reset();
  await tab.saved('4');
  await again(tab);
  tab.undoReset();
  await tab.saved(String(Number(FIRST) + 1));
  equal(await headingOf(tab), 'Two');
});

test('Undo reset after another start does not go over somebody else’s page', async (t) => {
  const tab = await edited(t);
  tab.reset();
  await tab.saved('4');
  await again(tab);
  for (const heading of ['One of theirs', 'Two of theirs', 'Theirs']) await tab.elsewhere(words(heading));
  await refused(tab, () => tab.undoReset());
});

test('a page put back by a Reset is somebody’s: a tab that is still at the start does not go over it', async (t) => {
  const tab = await openReloadTab(t);
  await tab.elsewhere(words('Theirs'));
  const theirs = await tab.draft(), { rev } = await other('/api/reset', { rev: theirs.rev });
  await refused(tab, () => tab.edit('Mine'));
  // Their Undo reset still works.
  await other('/api/draft', { ...theirs, rev });
  equal(await headingOf(tab), 'Theirs');
});

test('the first save’s answer is lost, and somebody puts the page to start with back: an edit is a conflict',
  async (t) => {
    const tab = await openReloadTab(t), { section } = await tab.draft();
    await unanswered(tab, 'Mine');
    await tab.elsewhere((page) => { page.section = section; });
    equal((await tab.draft()).start, true);
    await refused(tab, () => tab.edit('Mine too'));
  });

test('Undo reset does not go over a page somebody else wrote in and reset', async (t) => {
  const tab = await edited(t);
  tab.reset();
  await tab.saved('4');
  await tab.elsewhere(words('Theirs'));
  await other('/api/reset', { rev: (await tab.draft()).rev });
  await refused(tab, () => tab.undoReset());
});

/** A sender whose server has `now`, and takes a change to that. @param {any} t @param {any} saved @param {any} now */
function meets(t, saved, now) {
  const onto = /** @type {string[]} */ ([]);
  let page = now;
  t.mock.restoreAll();
  t.mock.method(globalThis, 'fetch', async (/** @type {string} */ path, /** @type {any} */ init) => {
    if (!init?.method) return Response.json(page);
    const sent = JSON.parse(init.body);
    if (sent.rev !== page.rev) return Response.json({ error: 'changed' }, { status: 409 });
    page = { ...page, ...sent, start: false, fresh: false, rev: String(Number(page.rev) + 1) };
    return Response.json(page);
  });
  const section = structuredClone(saved.section);
  section.blocks[0].text = 'Mine';
  return { onto, stored: () => page, send: () => draftSender().send('save', { ...saved, section }, saved,
    (rev) => draftPayload(section, saved.fields, rev, [], saved.values), (found) => { onto.push(found.rev); }) };
}
const block = (/** @type {string} */ id) => ({ type: 'paragraph', id, text: id });
const page = () => ({ section: { type: 'section', id: 's', blocks: [block('a'), block('b')] },
  fields: [{ name: 'one', title: 'One', type: 'string' }, { name: 'two', title: 'Two', type: 'string' }],
  values: { one: '1' }, rev: '1', start: true, fresh: true });

test('only the very same page to start with is built on', async (t) => {
  const same = meets(t, page(), { ...page(), rev: FIRST });
  await same.send();
  deepEqual([same.onto, same.stored().section.blocks[0].text], [[FIRST], 'Mine']);
  for (const [what, change] of /** @type {[string, (now: any) => void][]} */ ([
    ['a word', (now) => { now.section.blocks[1].text += '.'; }],
    ['the order of the blocks', (now) => { now.section.blocks.reverse(); }],
    ['a field', (now) => { now.fields.pop(); }],
    ['the order of the fields', (now) => { now.fields.reverse(); }],
    ['a value', (now) => { now.values.one = '2'; }],
    ['one more value', (now) => { now.values.two = ''; }],
    ['a page that has been put back', (now) => { delete now.fresh; }],
  ])) {
    const now = { ...page(), rev: FIRST };
    change(now);
    const one = meets(t, page(), now), before = structuredClone(now);
    await rejects(one.send(), DraftConflict, what);
    deepEqual([one.onto, one.stored()], [[], before], what);
  }
  const mine = meets(t, { ...page(), start: false }, { ...page(), rev: FIRST });
  await rejects(mine.send(), DraftConflict, 'this tab’s page is not the one to start with');
});

test('from the command line each start has its own first version, the page’s and the site’s', { timeout: 60000 },
  async (t) => {
    const first = async () => {
      const from = Date.now();
      const run = spawn(process.execPath, [fileURLToPath(new URL('../scripts/dev.mjs', import.meta.url)), '--port', '0'],
        { stdio: ['ignore', 'pipe', 'inherit'] });
      t.after(() => { run.kill(); });
      const [line] = await once(createInterface({ input: run.stdout }), 'line');
      const url = /http:\S+/.exec(line)?.[0];
      ok(url, line);
      const [page, site] = await Promise.all(['/api/draft', '/api/site'].map(async (path) =>
        (await fetch(new URL(path, url))).json()));
      const ended = once(run, 'exit');
      run.kill();
      await ended;
      for (const { rev } of [page, site]) {
        match(rev, /^\d+$/);
        ok(Number(rev) >= from && Number(rev) <= Date.now(), rev);
      }
      return { page, site };
    };
    const one = await first(), two = await first();
    notEqual(one.page.rev, two.page.rev);
    notEqual(one.site.rev, two.site.rev);
    deepEqual({ ...one.page, rev: '' }, { ...two.page, rev: '' }, 'it is the same page');
  });
