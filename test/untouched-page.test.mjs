// The page the server starts with is marked until something is stored. After another start of the server, only that page
// is the one a tab still has open, and Check page goes on with it.
import { deepEqual, doesNotMatch, equal, notEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { useChrome } from '../test-support/chrome-env.mjs';
import { again, FIRST, headingOf, other, refused } from '../test-support/other-start.mjs';
import { words } from '../test-support/own-page-undo.mjs';
import { openReloadTab } from '../test-support/reload-tab.mjs';

/** @typedef {import('../test-support/own-page-undo.mjs').Tab} Tab */

test('the mark of an untouched page goes with the first change, and is nowhere but in the draft', async (t) => {
  const tab = await openReloadTab(t), start = await tab.draft(), fresh = async () => (await tab.draft()).fresh;
  equal(start.fresh, true);
  await tab.reload();
  equal(await fresh(), true, 'reading changes nothing');
  const query = `/v1/data/query/verification?query=${encodeURIComponent('*[0]')}&perspective=drafts`;
  for (const path of ['/live', query]) {
    const res = await fetch(path);
    equal(res.status, 200);
    doesNotMatch(await res.text(), /\bfresh\b/, path);
  }
  tab.edit('One');
  await tab.saved('2');
  equal(await fresh(), undefined, 'a save');
  doesNotMatch(tab.kept(), /\bfresh\b/);
  tab.editor.undo();
  await tab.saved('3');
  deepEqual(await tab.draft(), { section: start.section, fields: [], rev: '3', start: true },
    'an Undo');
  tab.reset();
  await tab.saved('4');
  equal(await fresh(), undefined, 'a Reset');
  equal((await other('/api/draft', { ...start, rev: '4' })).fresh, undefined, 'a page sent with the mark');
});

/** A check that finds nothing. */
const clean = async (/** @type {string} */ _, /** @type {any} */ { rev }) =>
  ({ bundle: { status: 'pass', rev, laws: [], diffs: [] }, findings: [] });
/** Presses Check page. @param {Tab} tab @returns {Promise<string[]>} what Proof says */
async function check(tab) {
  const { ownerDocument: doc } = tab.editor;
  let done;
  doc.getElementById('check').dispatchEvent(
    new CustomEvent('action', { detail: { waitUntil(/** @type {any} */ work) { done = work; } } }));
  await done;
  return ['proof-state', 'proof-summary'].map((id) => doc.getElementById(id).textContent);
}
const STALE = 'Draft changed since the last check. Run Check page again.';

test('Check page goes on after another start with an untouched page, and the next edit is stored', async (t) => {
  useChrome(t, process.execPath); // The server looks for a Chrome first. None is started.
  const tab = await openReloadTab(t);
  await again(tab, clean);
  notEqual((await check(tab))[1], STALE);
  equal(tab.editor.isProofClean(), true);
  equal(tab.editor.rev, FIRST);
  tab.edit('Mine');
  await tab.saved(String(Number(FIRST) + 1));
  equal(await headingOf(tab), 'Mine');
});

test('Check page does not take somebody else’s page for this one', async (t) => {
  useChrome(t, process.execPath);
  const tab = await openReloadTab(t);
  await again(tab, clean);
  await tab.elsewhere(words('Theirs'));
  await other('/api/reset', { rev: (await tab.draft()).rev });
  equal((await check(tab))[1], STALE);
  equal(tab.editor.isProofClean(), false);
  await refused(tab, () => tab.edit('Mine'));
});
