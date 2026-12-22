// An author's hands on the editor in a real Chrome, for scripts/one-text*.mjs: a page with chosen paragraphs, real key
// presses, and a real copy and paste through the browser's own clipboard. It presses keys and reads what is drawn; it
// calls nothing of the editor's own. Escape is how an author ends writing (docs/decisions/0011).
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { portableParagraph } from '../src/model/paragraph-runs.js';
import { EDITOR, keyboard, openEditor, until } from './dev-editor-tab.mjs';
import { ABOVE, BELOW, HEAD, judge, MARK, runsOf, textOf, tidy } from './one-text-judge.mjs';
import { letterAt, said, savedWords, seen, writable } from './one-text-read.mjs';
import { paperEditorFile } from './paper-editor.mjs';

export const CTRL = 2, SHIFT = 8;
/** @typedef {import('./one-text-judge.mjs').Unit} Unit */

/** A page of these blocks, one below the other in the article's column. @param {any[]} blocks */
export function pageOf(blocks) {
  /** @type {Record<string, { area: number[], focal?: number[] }>} */ const places = {};
  let row = 1;
  for (const block of blocks) {
    const rows = block.src ? 4 : 2;
    places[block.id] = { area: [row, 5, row + rows, 21], ...(block.src && { focal: [0.5, 0.5] }) };
    row += rows;
  }
  return { type: 'section', id: 's1', blocks, layout: { mode: 'place', article: true, compactOrder: 'article',
    grid: { row: 'token:row.m', gap: 'token:gap.m' }, frames: { wide: { cols: 24, ref: true, places } },
    relations: [] } };
}
export const heading = { id: 'h1', type: 'heading', level: 1, heading: HEAD };
/** The target paragraph with one above and one below. @param {any} target its words, or its fields */
export const between = (target) => [heading, { id: 'above', type: 'paragraph', text: ABOVE },
  { id: 'target', type: 'paragraph', ...(typeof target === 'string' ? { text: target } : target) },
  { id: 'below', type: 'paragraph', text: BELOW }];

/** @param {import('node:test').TestContext} t @param {number} [width] */
export async function author(t, width = 1440) {
  process.env.AGILITY_PAPER_EDITOR = await paperEditorFile();
  const tab = await openEditor(t, width, 'light'), { send, evaluate, draft } = tab;
  const { counts, press } = keyboard(tab), url = await evaluate('location.href');
  const page = () => evaluate(`(${seen})()`), notes = () => evaluate(`(${said})()`);
  const letter = (/** @type {string} */ text, /** @type {number} */ at) =>
    evaluate(`(${letterAt})(${JSON.stringify(text)}, ${at})`);

  const load = async () => {
    // Nothing here asks to keep unsaved words when the page is left.
    await evaluate(`addEventListener('beforeunload', (ev) => ev.stopImmediatePropagation(), true)`);
    await send('Page.navigate', { url });
    await tab.ready();
    await until(() => evaluate(`!document.querySelector('meta[name=agility-paper-editor]')
      || !!customElements.get('bp-paper-canvas')`), 'the text editor');
    await evaluate(`oneTextPastes = []; addEventListener('paste', (ev) => oneTextPastes.push({ trusted: ev.isTrusted,
      html: ev.clipboardData.getData('text/html'), plain: ev.clipboardData.getData('text/plain') }), true)`);
  };
  /** Waits until nothing on the page or in the saved document changes any more. */
  const rest = async (quiet = 500) => {
    const end = performance.now() + 12000;
    let last = '', since = performance.now();
    while (performance.now() < end) {
      const now = JSON.stringify([await draft(), await page()]);
      const busy = await evaluate(`${EDITOR}.readOnly`);
      if (now !== last || busy) { last = now; since = performance.now(); }
      else if (performance.now() - since >= quiet) return;
      await sleep(40);
    }
    throw new Error('the page never came to rest');
  };
  /** Starts from these blocks, with no older steps to undo. @param {any[]} blocks @param {object} [values] */
  const fresh = async (blocks, values) => {
    const now = await draft(), section = pageOf(blocks);
    const body = JSON.stringify({ ...now, section, fields: [], ...(values && { values }) });
    const res = await fetch(new URL('/api/draft', url), { method: 'PUT', body });
    assert.equal(res.status, 200, `the page to start from is accepted: ${await res.text()}`);
    await evaluate('sessionStorage.clear()');
    await load();
    await rest(150);
  };
  /** Opens a paragraph for writing with a double-click on letter `at` of its words, then goes `right` letters from the
   * start of the line there, or to its end. An empty paragraph has no letters: its box is clicked.
   * @param {string} text @param {{ at?: number, right?: number }} [where] */
  const open = async (text, { at = 0, right = undefined } = {}) => {
    const place = text ? await letter(text, at) : await evaluate(`(() => {
      const box = document.querySelector('[data-block-id=target]');
      box.scrollIntoView({ block: 'center' });
      const r = box.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    assert.ok(place, `"${text}" is on the page`);
    for (const clickCount of [1, 2]) for (const type of ['mousePressed', 'mouseReleased'])
      await send('Input.dispatchMouseEvent', { type, x: place.x + 1, y: place.y, button: 'left', clickCount });
    // As in test-support/rich-writing.mjs: a key right after the click is undone by the editor's library.
    await sleep(300);
    assert.ok(await evaluate(`(${writable})()`), 'the text opens for writing');
    await hit(right === undefined ? 'End' : 'Home');
    for (let i = 0; i < (right ?? 0); i++) await press('ArrowRight');
    await sleep(80);
  };
  /** Presses keys as someone who looks between them. @param {string} key */
  const hit = async (key, modifiers = 0, times = 1) => {
    for (let i = 0; i < times; i++) await press(key, modifiers);
    await sleep(80);
  };
  const type = async (/** @type {string} */ words) => { for (const c of words) await press(c); await sleep(80); };
  /** Types without waiting for the page, one key each `gap` ms. A line end is Enter, or `line`'s modifiers with it.
   * @param {string} words @param {number} gap */
  const race = async (words, gap, line = 0) => {
    const start = performance.now(), sent = [];
    for (const [i, c] of [...words].entries()) {
      await sleep(Math.max(0, start + i * gap - performance.now()));
      sent.push(press(c === '\n' ? 'Enter' : c, c === '\n' ? line : 0));
    }
    await Promise.all(sent);
    return Math.round((performance.now() - start) / words.length);
  };
  /** Puts a text on the browser's clipboard, exactly as given, as a copy in another program would. */
  const copy = async (/** @type {{ html?: string, plain?: string }} */ { html = '', plain = '' }) => {
    const { result } = await send('Runtime.evaluate', { userGesture: true, returnByValue: true, expression: `(() => {
      const box = document.body.appendChild(document.createElement('textarea'));
      box.value = 'x';
      box.select();
      addEventListener('copy', (ev) => {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        ev.clipboardData.setData('text/plain', ${JSON.stringify(plain)});
        if (${!!html}) ev.clipboardData.setData('text/html', ${JSON.stringify(html)});
      }, { capture: true, once: true });
      const done = document.execCommand('copy');
      box.remove();
      return done; })()` });
    assert.equal(result.value, true, 'the text is on the clipboard');
  };
  /** Ctrl+V, a paste by the browser itself. */
  const paste = async () => {
    const key = { key: 'v', code: 'KeyV', windowsVirtualKeyCode: 86, modifiers: CTRL };
    counts.total++;
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...key, commands: ['Paste'] });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
    await sleep(80);
  };
  const pastes = () => evaluate('oneTextPastes');
  const state = async () => {
    const all = await page(), top = all[0]?.box[1] ?? 0;
    return all.map((/** @type {any} */ each) => ({ text: tidy(each.text), top: Math.round(each.box[1] - top) }));
  };
  /** Ends the writing, then reads the page, the saved document, and the page after a reload. */
  const found = async (leave = true) => {
    if (leave) await hit('Escape');
    await rest();
    const shown = await page(), { section } = await draft();
    const ran = await evaluate('!!window.oneTextRan');
    await load();
    await rest(150);
    return { page: shown, saved: savedWords(section), again: await page(), section, said: [],
      ran: ran || await evaluate('!!window.oneTextRan'), unsafe: /javascript:|<script/i.test(JSON.stringify(section)) };
  };
  return { ...tab, counts, press, hit, type, race, copy, paste, pastes, open, fresh, load, rest, page, notes, letter,
    state, found, mark: () => hit(MARK), writable: () => evaluate(`(${writable})()`) };
}

/** @typedef {{ case: string, place: string, passed: boolean, why: string[], counts?: boolean, lost?: number,
 *   moved?: number, extra?: number, keys?: number | null, px?: number, letters?: number }} Row */
/** One result line for a case: printed, and kept in ONE_TEXT_OUT for scripts/one-text.mjs.
 * @param {import('node:test').TestContext} t @param {Row} row */
export function report(t, row) {
  const line = JSON.stringify(row), out = process.env.ONE_TEXT_OUT;
  t.diagnostic(`ONE-TEXT ${line}`);
  if (!out) return;
  mkdirSync(out, { recursive: true });
  appendFileSync(join(out, 'lines.jsonl'), `${line}\n`);
}

/** @typedef {Awaited<ReturnType<typeof author>>} Page */
/** @typedef {import('./one-text-judge.mjs').Seen} Seen */
/** One case: the page it starts from, what the author does, and every paragraph that should then be on the page.
 * `hand` is the right result as blocks, when it is not paragraphs alone. `after` finds what only this case asks for.
 * @typedef {{ name: string, place: string, counts?: boolean, blocks: any[], values?: object, want: Unit[],
 *   hand?: any[], rule?: Parameters<typeof judge>[2],
 *   act: (page: Page, say: (what: unknown) => void) => Promise<Partial<Row> & { said?: string[], want?: Unit[] }>,
 *   after?: (got: Awaited<ReturnType<Page['found']>>, page: Page) => string[] | Promise<string[]> }} Case */

/** Runs one case and reports it, also when it never gets to its end. Red unless the case passed.
 * @param {import('node:test').TestContext} t @param {Page} page @param {Case} each */
export const runCase = (t, page, each) => t.test(`${each.name}, ${each.place}`, { timeout: 100000 }, async (s) => {
  const { name, place, counts, blocks, values, rule } = each, log = /** @type {unknown[]} */ ([]);
  /** @type {Row} */ let row = { case: name, place, passed: false, why: [] };
  try {
    await page.fresh(blocks, values);
    page.counts.total = 0;
    const { why = [], said = [], want = each.want, ...more } = await each.act(page, (what) => log.push(what));
    const got = { ...await page.found(), said }, keys = page.counts.total;
    const texts = (/** @type {Seen[]} */ list) => list.map((one) => tidy(one.text));
    log.push({ want: want.map((unit) => unit.text ?? unit.runs), page: texts(got.page), again: texts(got.again),
      saved: got.saved.map((one) => one.runs) });
    const end = judge(want, got, rule), all = [...why, ...end.why, ...await each.after?.(got, page) ?? []];
    row = { ...row, ...end, ...more, keys, passed: !all.length, why: all };
  } catch (error) { row.why = [`stopped: ${String(error?.message ?? error).split('\n')[0]}`]; }
  if (counts === false) row.counts = false;
  report(s, row);
  if (row.passed) return;
  for (const part of log) s.diagnostic(JSON.stringify(part).slice(0, 4000));
  if (counts !== false) assert.fail(`${name}, ${place}: ${row.why.join(', ')}`);
});

/** The blocks a page of these paragraphs is saved as. @param {Unit[]} units */
export const blocksOf = (units) => units.map((unit, i) => unit.kind === 'heading' ? { ...heading } : {
  id: `p${i}`, type: 'paragraph', ...runsOf(unit).some((run) => run.italic || run.href)
    ? { content: portableParagraph(runsOf(unit)) } : { text: textOf(unit) } });
