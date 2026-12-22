// Decides whether undo and redo stop at the same places, and whether the caret kept its place on the way to the next
// line. As one-text-judge.mjs, from what was read alone; no browser here.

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
