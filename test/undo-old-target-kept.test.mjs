// What a step keeps of a link target nobody could set today (undo-old-target.test.mjs has the editor): through a
// reload, in the form older steps are stored in, and against a heading that has taken the target since. Only that step
// may put the target back. The same patch from an agent, an app or an author is refused.
import { deepEqual, equal, ok, throws } from 'node:assert/strict';
import { test } from 'node:test';
import { devDocument } from '../scripts/lib/draft.mjs';
import { applyBlockPatch, decodeHistoryOp, encodeHistoryOp } from '../src/ops/patch-block.js';
import { pageWith } from '../test-support/old-words.mjs';
import { openReloadTab } from '../test-support/reload-tab.mjs';

const h = (/** @type {string} */ id, /** @type {string} */ heading, /** @type {string} */ anchor) =>
  ({ type: 'heading', id, heading, level: 2, anchor });
const patch = (/** @type {string} */ id, /** @type {string} */ anchor) => ({ op: 'patch-block', id, set: { anchor } });
const json = (/** @type {any} */ value) => JSON.parse(JSON.stringify(value));
const stored = (/** @type {any} */ op) => decodeHistoryOp(json(encodeHistoryOp(op)));
const TAKEN = { name: 'OpRefused', code: 'anchor', message: 'link target is taken' };
const SHARED = pageWith(h('b', 'Spring', 'times'), h('c', 'Summer', 'times'), h('d', 'Autumn', 'sale'));
const SPACED = pageWith(h('b', 'Spring', 'old times'), h('c', 'Summer', 'summer'));
const PAGES = { shared: SHARED, 'with a space': SPACED, 'the page’s own': pageWith(h('b', 'Spring', 's')) };
/** The page with other link targets. @param {any} page @param {Record<string, string>} targets */
const withTargets = (page, targets) => ({ ...page, blocks: page.blocks.map((/** @type {any} */ block) =>
  block.id in targets ? { ...block, anchor: targets[block.id] } : block) });

/** A tab on that page, with the target of `b` changed twice and both steps saved.
 * @param {import('node:test').TestContext} t @param {any} section */
async function changedTwice(t, section) {
  const tab = await openReloadTab(t);
  await tab.elsewhere((page) => { page.section = structuredClone(section); });
  await tab.visit();
  let rev = Number((await tab.draft()).rev);
  const pages = [tab.editor.section];
  deepEqual(pages[0], section);
  const save = async () => { await tab.saved(String(++rev)); return (await tab.draft()).section; };
  for (const anchor of ['spring', 'hours']) {
    ok(tab.editor.apply(patch('b', anchor), 'Link target'));
    pages.push(await save());
  }
  deepEqual(pages.slice(1), [withTargets(section, { b: 'spring' }), withTargets(section, { b: 'hours' })]);
  return { tab, pages, save };
}

for (const [name, page] of Object.entries({ ...PAGES, ordinary: withTargets(SHARED, { b: 'first' }) })) {
  test(`a target ${name}: a reload keeps the steps, and Undo and Redo bring it back`, async (t) => {
    const { tab, pages, save } = await changedTwice(t, page);
    await tab.reload();
    equal(tab.state().undo, 2);
    for (const before of [pages[1], pages[0]]) {
      equal(tab.editor.undo(), true, tab.state().error);
      deepEqual(await save(), before);
      await tab.reload();
    }
    for (const after of [pages[1], pages[2]]) {
      equal(tab.editor.redo(), true, tab.state().error);
      deepEqual(await save(), after);
      await tab.reload();
    }
    equal(tab.editor.undo(), true);
    deepEqual(await save(), pages[1]);
    equal(tab.editor.undo(), true, 'the step made again by Redo has it too');
    deepEqual(await save(), pages[0]);
  });
}

/** Steps a tab can hold, made from today's.
 * @type {Record<string, (each: any) => any>} */
const KEPT = {
  'an older version kept, which say nothing of who shared the target': ({ op }) => ({ op }),
  'with a damaged list of who shared it': (each) => each.restore
    ? { ...each, restore: { ...each.restore, shared: {} } } : each,
};
for (const [what, keep] of Object.entries(KEPT)) {
  test(`steps ${what}: the shared target is refused, and nothing else is lost`, async (t) => {
    const { tab, pages, save } = await changedTwice(t, SHARED), kept = JSON.parse(tab.kept());
    const keys = Object.keys(kept).filter((key) => key.startsWith('agility:standalone-history:'));
    equal(keys.length, 1);
    const all = JSON.parse(kept[keys[0]]);
    equal(all.undo.length, 2);
    for (const each of all.undo) each.ops = each.ops.map(keep);
    kept[keys[0]] = JSON.stringify(all);
    await tab.duplicate(JSON.stringify(kept));
    equal(tab.state().undo, 2);
    equal(tab.editor.undo(), true);
    deepEqual(await save(), pages[1]);
    equal(tab.editor.undo(), false);
    deepEqual([tab.editor.section, (await tab.draft()).section, tab.state().undo], [pages[1], pages[1], 1]);
  });
}

test('a stored list of headings that is damaged gives no permission, and what is stored is a copy', () => {
  const { section, inverse } = applyBlockPatch(SHARED, patch('b', 'spring')), kept = json(encodeHistoryOp(inverse));
  deepEqual(kept.restore?.shared, ['c']);
  for (const shared of [{}, 'cc', 'c', 5, true, null, ['c', 5], [['c']]]) {
    const op = decodeHistoryOp(json({ ...kept, restore: { ...kept.restore, shared } }));
    throws(() => applyBlockPatch(section, op), TAKEN, JSON.stringify(shared));
  }
  const first = encodeHistoryOp(inverse), op = decodeHistoryOp(kept);
  first.restore.shared.length = 0;
  kept.restore.shared.length = 0;
  for (const undo of [inverse, op]) deepEqual(applyBlockPatch(section, undo).section, SHARED);
});

test('a malformed target an older version kept with its permission comes back', () => {
  const op = decodeHistoryOp({ op: patch('b', 'old times'),
    restore: { type: 'heading', slots: [['anchor', true]] } });
  deepEqual(applyBlockPatch(withTargets(SPACED, { b: 'spring' }), op).section, SPACED);
});

for (const [form, keep] of /** @type {[string, (op: any) => any][]} */ (
  [['as made', (op) => op], ['stored', stored]])) {
  for (const [name, page] of Object.entries(PAGES)) {
    test(`${form}, a target ${name}: the step puts it back, and a copy of the same patch is refused`, () => {
      const { section, inverse } = applyBlockPatch(page, patch('b', 'spring')), undo = keep(inverse);
      const back = applyBlockPatch(section, undo);
      deepEqual(back.section, page);
      const again = applyBlockPatch(page, keep(back.inverse));
      deepEqual(again.section, section);
      deepEqual(applyBlockPatch(section, keep(again.inverse)).section, page);
      throws(() => applyBlockPatch(section, json(undo)), { name: 'OpRefused' });
    });
  }

  test(`${form}: a heading that has taken a shared target since keeps it, one that had it doesn’t count`, () => {
    const made = applyBlockPatch(SHARED, patch('b', 'spring')), undo = keep(made.inverse);
    for (const now of [{ d: 'times' }, { c: 'summer', d: 'times' }])
      throws(() => applyBlockPatch(withTargets(made.section, now), undo), TAKEN, JSON.stringify(now));
    for (const now of [{}, { c: 'summer' }, { d: 'autumn' }]) {
      const page = withTargets(made.section, now);
      deepEqual(applyBlockPatch(page, undo).section, withTargets(page, { b: 'times' }), JSON.stringify(now));
    }
  });

  test(`${form}: a malformed target is refused when another heading has taken it since`, () => {
    const made = applyBlockPatch(SPACED, patch('b', 'spring')), undo = keep(made.inverse);
    throws(() => applyBlockPatch(withTargets(made.section, { c: 'old times' }), undo), TAKEN);
    deepEqual(applyBlockPatch(made.section, undo).section, SPACED);
    const both = withTargets(SPACED, { c: 'old times' }), next = applyBlockPatch(both, patch('b', 'spring'));
    deepEqual(applyBlockPatch(next.section, keep(next.inverse)).section, both, 'it had it then too');
  });

  test(`${form}: a target only one heading had is refused when another has taken it since`, () => {
    const page = withTargets(SHARED, { b: 'first' }), made = applyBlockPatch(page, patch('b', 'spring'));
    const undo = keep(made.inverse);
    throws(() => applyBlockPatch(withTargets(made.section, { d: 'first' }), undo), TAKEN);
    deepEqual(applyBlockPatch(made.section, undo).section, page);
  });
}

test('one step that changes the words and a shared target is taken back whole', () => {
  const set = { heading: 'June', anchor: 'spring' };
  const { section, inverse } = applyBlockPatch(SHARED, { op: 'patch-block', id: 'b', set });
  deepEqual(section.blocks[1], { ...SHARED.blocks[1], ...set });
  const back = applyBlockPatch(section, stored(inverse));
  deepEqual(back.section, SHARED);
  deepEqual(applyBlockPatch(back.section, stored(back.inverse)).section, section);
});

test('an agent’s shared or malformed target, or the page’s own, is refused, and an ordinary one goes in', async () => {
  const doc = devDocument({ name: 'agent', token: 'test-only' }, SHARED);
  const send = (/** @type {string} */ anchor) => {
    const sent = JSON.stringify({ op: { op: 'patch-block', id: 'd', patch: { anchor } }, ifRev: doc.draft.rev });
    return doc.route(/** @type {any} */ ({ method: 'POST', headers: { authorization: 'Bearer test-only' },
      async *iterator() { yield Buffer.from(sent); } }),
    (/** @type {number} */ status, /** @type {any} */ body) => [status, body.error?.message]);
  };
  deepEqual(await send('times'), [422, 'link target is taken']);
  deepEqual(await send('s'), [422, 'link target is taken']);
  deepEqual(await send('old times'), [422, 'invalid value for anchor']);
  deepEqual(doc.draft.section, SHARED);
  deepEqual(await send('autumn'), [200, undefined]);
  deepEqual(doc.draft.section, withTargets(SHARED, { d: 'autumn' }));
});
