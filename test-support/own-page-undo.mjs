// A tab with two saved edits, and the two ways a reload of it may end: Undo goes on, or it starts over and nothing of
// the author's words is left (test/undo-own-page*.test.mjs).
import assert from 'node:assert/strict';
import { openReloadTab } from './reload-tab.mjs';

export const NOTE = 'Undo starts over: the page was changed outside this tab since your last edit here.';
const NONE = { undo: 0, redo: 0 };
export const EMPTY = '{}';
/** Another page's words. @param {string} heading */
export const words = (heading) => (/** @type {any} */ page) => {
  const [block] = (page.section ?? page.sections[0]).blocks;
  block['heading' in block ? 'heading' : 'text'] = heading;
};

/** A tab with two saved edits. @param {import('node:test').TestContext} t @param {{ barkpark?: boolean }} [on] */
export async function edited(t, on) {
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
export async function startsOver(tab, { note = '', heading }) {
  assert.deepEqual(tab.state(), { note, error: '', ...NONE });
  assert.equal(tab.kept(), EMPTY, 'the browser keeps none of the words');
  const before = await tab.draft();
  assert.deepEqual([tab.editor.undo(), tab.editor.redo()], [false, false]);
  assert.equal(tab.heading(), heading);
  assert.deepEqual(await tab.draft(), before);
}
/** The steps are here, and the last one goes back to `to`. @param {Tab} tab @param {number} undo @param {string} to */
export async function goesOn(tab, undo, to) {
  assert.deepEqual(tab.state(), { note: '', error: '', undo, redo: 0 });
  const before = tab.heard;
  assert.equal(tab.editor.undo(), true);
  await tab.saved(/^\d+$/.test(before) ? String(Number(before) + 1) : `${before}a`);
  const { section, sections } = await tab.draft();
  assert.equal((section ?? sections[0]).blocks[0].heading ?? (section ?? sections[0]).blocks[0].text, to);
}
