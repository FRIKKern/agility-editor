// Decides whether undo and redo stop at the same places, whether the caret kept its place on the way to the next line,
// and whether a phone layout the author arranged was left alone. As one-text-judge.mjs, from what was
// read alone; no browser here.

import { tidy } from './one-text-judge.mjs';

/** @typedef {{ text: string, top: number }[]} State what the page shows at one moment, and where */
/** @param {State} a @param {State} b */
export const sameState = (a, b) => a.length === b.length
  && a.every((each, i) => each.text === b[i].text && Math.abs(each.top - b[i].top) <= 4);

/** Undo and redo all the way. `made` holds the page before the first step and after each one, `pastes` the
 * places in it right after a paste.
 * @param {State[]} made @param {State[]} back @param {State[]} forth @param {number[]} pastes */
export function judgeSteps(made, back, forth, pastes) {
  const once = (/** @type {State[]} */ list) => list.filter((each, i) => !i || !sameState(each, list[i - 1]));
  const end = made[made.length - 1], down = once([end, ...back]), up = once([down[down.length - 1], ...forth]);
  const why = [];
  if (!sameState(down[down.length - 1], made[0])) why.push('undo stops early');
  if (!sameState(up[up.length - 1], end)) why.push('redo stops early');
  let at = 0;
  const places = [...made].reverse().map((state) => {
    const found = down.findIndex((each, i) => i >= at && sameState(each, state));
    if (found >= 0) at = found;
    return found;
  }).reverse();
  if (places.includes(-1)) why.push('a step is skipped');
  else if (pastes.some((i) => places[i - 1] !== places[i] + 1)) why.push('a paste is not one step');
  const turned = [...up].reverse();
  if (turned.length !== down.length || !turned.every((each, i) => sameState(each, down[i])))
    why.push('redo passes other places than undo');
  return { passed: !why.length, why, undo: down.length - 1, redo: up.length - 1 };
}

/** How far the caret moved sideways on its way to the next line, at most one letter's width.
 * @param {number} from @param {{ x: number, letter: number }} to */
export function judgeColumn(from, to) {
  const px = Math.round(Math.abs(to.x - from) * 10) / 10, letters = Math.round(px / to.letter * 100) / 100;
  return { px, letters, passed: letters <= 1 };
}

/** @typedef {import('./one-text-judge.mjs').Seen} Seen */
/** What a change did to a phone layout the author arranged: a block nobody touched has moved, the phone shows other
 * paragraphs than the wide page does, or words overlap. A join that wasn't made is on both pages, and no fault here.
 * @param {Seen[]} was the phone before @param {Seen[]} now the phone after @param {Seen[]} wide the wide page after
 * @param {string[]} others the words of the blocks nobody touched, the topmost second */
export function phoneChanges(was, now, wide, others) {
  const at = (/** @type {Seen[]} */ page) => {
    const found = others.map((words) => page.find((each) => tidy(each.text) === words)?.box);
    // Measured from the topmost of them: what stands above the page may grow or shrink.
    const top = found[1]?.[1] ?? 0;
    return found.map((box) => box ? [box[0], box[1] - top, box[2], box[3] - top] : null);
  };
  const before = at(was), after = at(now), why = [];
  if (!before.every((box, i) => box && after[i] && box.every((edge, j) => Math.abs(edge - after[i][j]) <= 2)))
    why.push('a block nobody touched moved on the phone');
  const rest = (/** @type {Seen[]} */ page) => page.map((each) => tidy(each.text))
    .filter((words) => !others.includes(words)).join('|');
  if (rest(now) !== rest(wide)) why.push('the phone shows other paragraphs');
  const meet = (/** @type {number[]} */ a, /** @type {number[]} */ b) => a[0] < b[2] - 1.5 && b[0] < a[2] - 1.5
    && a[1] < b[3] - 1.5 && b[1] < a[3] - 1.5;
  if (now.some((a, i) => now.some((b, j) => i < j && meet(a.box, b.box)))) why.push('words overlap on the phone');
  return why;
}
