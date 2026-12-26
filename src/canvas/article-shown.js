// What the author sees of where a carried block will land in an article: the place, open between the others, or main's
// line (landing-line.js). The line is there where the others can't make room: with less motion asked for, to the side,
// for blocks that don't stand together, and where the edge that goes in front is out of sight, and so the place too.
import { rehearsal } from './drop-shown.js';
import { inSight } from './in-sight.js';
import { landingLine } from './landing-line.js';
import { inWindow, staysPut } from './let-go.js';
import { isCalm } from './motion.js';
import { holdRoom, together } from './soft-room.js';

/** @typedef {import('./pointer.js').Press} Press */
/** How long a press has lasted when the page after a drop is drawn out of sight, in ms. It is the longest work of a
 * drag, so it is done before the hand moves. A quick click never comes that far. */
const RESTS = 150;

/** Whether the others make room for what `press` carries. @param {HTMLElement} canvas @param {Press} press */
export const makesRoom = (canvas, { flow, context: { flow: takes, section, ids } }) => flow && takes !== false
  && !isCalm(canvas.ownerDocument) && together(section, ids);

/** The page after a drop. @param {HTMLElement} canvas @param {Press} press */
const ahead = (canvas, press) => press.shown ??= rehearsal(canvas, () => {
  press.room?.forget();
  press.frame.later();
});

/** @param {HTMLElement} canvas @param {Press} press @param {() => boolean} waits whether it is still only pressed */
export function drawAhead(canvas, press, waits) {
  if (!makesRoom(canvas, press)) return;
  canvas.ownerDocument.defaultView?.setTimeout?.(() => {
    if (waits()) ahead(canvas, press).after(press.context, []);
  }, RESTS);
}

/** @param {HTMLElement} canvas @param {Press} press @param {number[]} sides how far to the side each block goes */
export function showInArticle(canvas, press, sides) {
  const { hold, slot } = press, stays = !inWindow(press) || (!slot && staysPut(press));
  if (hold?.bare && press.room === undefined) {
    press.room = holdRoom(canvas, press, hold.above, (ops) => ahead(canvas, press).after(press.context, ops), () => {
      press.shown?.end();
      press.shown = undefined;
      press.room?.forget();
      press.frame.later();
    });
    hold.keep(press.room);
  }
  const { room } = press, open = room?.open(stays || !slot ? null : slot.index);
  if (room && !open) {
    // There is no page to read it from: all is as where nothing glides.
    hold?.keep(undefined);
    press.room = null;
  }
  landingLine(press, stays || (!!open && !!slot && inFront(press)), sides);
}

/** Whether the edge that goes in front is in sight. @param {Press} press */
function inFront({ hold, slot, blockId, context: { section } }) {
  if (!hold || !slot) return false;
  const { x, y } = hold.edge(slot.index < section.blocks.findIndex(({ id }) => id === blockId));
  const { top, bottom } = inSight(hold.above, x);
  return y >= top && y <= bottom;
}
