// The longer cases: undo and redo all the way (T9), ten paragraphs typed in a row (T10), and the same paragraphs in the
// same order everywhere else the page is shown.
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { inspectSection } from '../src/chrome/mail-preview-view.js';
import { project } from '../src/chrome/tui-project.js';
import { between } from './one-text-blocks.mjs';
import { ABOVE, apart, BELOW, pasted, readCases, textOf, tidy } from './one-text-judge.mjs';
import { rule, text, under, WORDS } from './one-text-keys.mjs';
import { judgeSteps } from './one-text-steps.mjs';
import { CTRL, SHIFT } from './one-text-tab.mjs';

/** @typedef {import('./one-text-case.mjs').Case} Case */
/** @typedef {import('./one-text-tab.mjs').Page} Page */

/** Does each step and keeps what the page shows after it, then goes back and forth again by the keys alone.
 * @param {Page} page @param {(() => Promise<unknown>)[]} steps @param {number[]} pastes which steps are pastes */
export async function backAndForth(page, steps, pastes) {
  const made = [await page.state()];
  for (const step of steps) {
    await step();
    await page.rest(300);
    made.push(await page.state());
    // The editor's library makes one step of what is less than 500 ms apart. An author who stops to look is slower.
    await sleep(650);
  }
  const travel = async (/** @type {number} */ modifiers) => {
    const states = [];
    // Three presses that change nothing are the end of the way.
    for (let still = 0, last = JSON.stringify(await page.state()); still < 3 && states.length < 60;) {
      await page.hit('z', modifiers);
      await page.rest(250);
      states.push(await page.state());
      const now = JSON.stringify(states[states.length - 1]);
      still = now === last ? still + 1 : 0;
      last = now;
    }
    return { states, writable: await page.writable() };
  };
  const back = await travel(CTRL), forth = await travel(CTRL | SHIFT);
  const { why, undo, redo } = judgeSteps(made, back.states, forth.states, pastes);
  if (!back.writable) why.push('after undo there is no caret to write on with');
  if (!forth.writable) why.push('after redo there is no caret to write on with');
  const short = (/** @type {typeof made} */ list) => list.map((state) => state.slice(2, -1).map((each) => each.text));
  return { why, undo, redo, log: { made: short(made), back: short(back.states), forth: short(forth.states) } };
}

/** @type {Case} */
const STEPS = { name: 'T9', place: 'undo and redo all the way', blocks: between(WORDS), rule,
  want: under(text(ABOVE), text('The lamp now'), text('First pasted line.Second pasted line:stands here.'),
    text(BELOW)),
  async act(page, say) {
    await page.copy({ plain: 'First pasted line.\n\nSecond pasted line:' });
    await page.open(WORDS, { right: 9 });
    const { log, ...row } = await backAndForth(page, [() => page.type('now '), () => page.hit('Enter'),
      () => page.paste(), async () => { await page.hit('Home'); await page.hit('Backspace'); }], [3]);
    say(log);
    return row;
  } };

export const TEN = ['One lamp by a door', 'two on a long shelf', 'three over a table', 'four in the hall',
  'five are at rest', 'six need new oil', 'seven burn all night', 'eight hang outside', 'nine wait in a box',
  'ten light the way'];
/** Paragraphs so short that the next one ends while the last is still being saved. */
const SHORT = ['Oil', 'Wick', 'Tea', 'Rye', 'Jam', 'Salt', 'Soap', 'Ink', 'Rope', 'Wax'];
/** @param {string} place @param {number} gap ms between keys @param {number} [answer] ms until a save is answered
 * @param {string[]} [paragraphs] @returns {Case} */
const typed = (place, gap, answer = 0, paragraphs = TEN) => ({ name: 'T10', place, rule,
  blocks: between(''), want: under(text(ABOVE), ...paragraphs.map(text), text(BELOW)),
  async act(page) {
    await page.open('');
    if (answer) assert.ok(await page.slow(answer) >= answer, 'the server answers late');
    try {
      const pace = await page.race(paragraphs.join('\n'), gap);
      if (answer) await page.rest(answer * 3);
      return { pace };
    } finally { if (answer) await page.slow(0); }
  } });

/** The words of a page's markup, each tag a space. @param {string} html */
const bare = (html) => tidy(html.replace(/<(style|script|title)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]*>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/\s+/g, ' '));
/** Whether every paragraph is there, one after the other. @param {string} words @param {string[]} texts */
export function inOrder(words, texts) {
  let from = 0;
  return texts.every((each) => {
    const at = words.indexOf(each, from);
    from = at + each.length;
    return at >= 0;
  });
}
const FIRST = readCases()[0], EVERYWHERE = pasted(FIRST, 'middle');
/** @type {Case} */
const SURFACES = { name: 'P1', place: 'the same order everywhere', blocks: between('Before  after'), want: EVERYWHERE,
  async act(page) {
    await page.copy(FIRST);
    await page.open('Before  after', { right: 7 });
    await page.paste();
    return {};
  },
  async after({ section }, page) {
    const texts = EVERYWHERE.map(textOf), why = [];
    const live = await (await fetch(new URL('/live', await page.evaluate('location.href')))).text();
    if (!inOrder(bare(live), texts)) why.push('the live page differs');
    if (!inOrder(bare(inspectSection(section, {}, section.blocks, []).html), texts)) why.push('the email differs');
    // The terminal breaks its lines, so its words are compared without spaces.
    const flat = (/** @type {string} */ words) => words.replace(/\s+/g, '');
    if (!inOrder(flat(JSON.stringify(project(section, {}, []).blocks)), texts.map(flat)))
      why.push('the terminal differs');
    await page.resize(390);
    await page.rest(400);
    const narrow = await page.page();
    if (narrow.map((each) => tidy(each.text)).join('|') !== texts.join('|')) why.push('the narrow page differs');
    if (!apart(narrow)) why.push('words overlap on the narrow page');
    await page.resize(1440);
    return why;
  } };

export const JOURNEY_CASES = [STEPS, typed('steady, 100 ms a key', 100), typed('fast, 25 ms a key', 25),
  typed('slow saves, 100 ms a key', 100, 300), typed('slow saves, 25 ms a key', 25, 300),
  typed('slow saves, short, 50 ms a key', 50, 300, SHORT), SURFACES];
