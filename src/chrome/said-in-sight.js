// What the bar says is seen when it is said. Where its place (said-place.js) is out of sight, as on a scrolled page,
// low on an app's page, or behind a phone's keyboard, its line is shown at the edge of what the author sees there
// (seen-part.js): at the top, under what the app keeps there, or at the bottom where the top has the caret. Without
// room it stays in its place, which keeps its room, so nothing moves. In the DOM it stays where it is: the browser's
// top layer shows it.
// So it is too for an author who has zoomed in, once that rests, and then off the bar's own buttons.
import { caretBox } from './caret-line.js';
import { besideIn, seenPart, wordsIn } from './seen-part.js';

/** Air round the line, and how long after a press nothing moves: the click comes after it (top-row.js), in ms.
 * Zoomed in, a line with less than ROOM, in em, would be a pile of single words. */
const AIR = 8, REST = 300, ROOM = 8;
const DIALOG = 'dialog[open], ui-dialog-content:not([hidden]), ui-alert-dialog-content:not([hidden]), '
  + '[aria-modal=true]:not([hidden])';
const PRESSED = 'ui-button, button, a[href]';
/** Over what the browser gives a popover. Its edge is outside its box, so its words break as in their place. */
const LIFTED = { position: 'fixed', margin: '0', padding: '0', border: '0', height: 'auto',
  background: 'var(--ui-background, Canvas)', boxShadow: `0 0 0 ${AIR - 1}px var(--ui-background, Canvas), `
    + `0 0 0 ${AIR}px var(--ui-border, currentColor)`, outline: '1px solid transparent', outlineOffset: `${AIR}px` };
const OWN = [...Object.keys(LIFTED), 'inset', 'width', 'maxWidth', 'maxHeight', 'overflow', 'pointerEvents'];

/** @typedef {import('./seen-part.js').Box} Box */
/** Two editors on one page would have their lines on each other: only the one that spoke last has it lifted.
 * @type {WeakMap<Document, () => void>} */ const front = new WeakMap();

/** Follows the place `line` stands in. Without a browser that has a top layer, nothing is done.
 * @param {HTMLElement} line
 * @returns {{ lower: () => () => void, stop: () => void } | undefined} `lower` puts the line back while its words are
 *   fitted to the place, and answers what takes it up again */
export function keepInSight(line) {
  const hold = line.parentElement, doc = line.ownerDocument, win = doc.defaultView, eye = win?.visualViewport;
  if (!hold || !win?.IntersectionObserver || !win.requestAnimationFrame || !line.showPopover) return;
  let home = { left: 0, right: 0 }; // of the line in its place
  let up = false, pressed = false, low = false, frame = 0, shown = '';
  /** @type {ReturnType<typeof setTimeout> | undefined} */ let rest;
  /** @type {ReturnType<typeof setTimeout> | undefined} */ let still;
  const zoom = () => (eye && eye.scale > 1.01 ? eye.scale : 0);
  let zoomed = zoom(), moving = false, words = home, from = 0; // `words`: in their place, which began at `from`

  /** Whether there is something to see. A hint nobody asked for stays in its place (said-hang.js), and so does how to
   * write (`data-help`, ../element/key-note.js). */
  const speaks = () => line.style.visibility !== 'hidden' && [...line.children].some((box) =>
    !(/** @type {HTMLElement} */ (box).hidden) && !box.hasAttribute('data-hint')
    && !box.querySelector('[data-help]') && !!box.textContent?.trim());
  /** The place itself can scroll (halfAtMost in calm-bar.js), which is no part of the app. */
  const seen = () => seenPart(line.closest('bp-agility') ?? hold.parentElement, win);
  /** Where what stays at the top or the bottom ends, over the width of `span`. What is higher than half of what is seen
   * is no bar. @param {Box} area @param {Box} span @param {boolean} foot at the bottom
   * @param {boolean} [others] not one that the place is in */
  const edge = (area, span, foot, others = false) => {
    let at = foot ? area.bottom : area.top;
    const most = (area.bottom - area.top) / 2, looked = new Set();
    /** @param {Element} node */
    const stays = (node) => {
      const { position, top, bottom } = win.getComputedStyle(node);
      return position === 'fixed' || (position === 'sticky' && (foot ? bottom : top) !== 'auto');
    };
    for (let more = true; more;) {
      more = false;
      for (const x of [span.left + 1, (span.left + span.right) / 2, span.right - 1]) {
        for (const hit of doc.elementsFromPoint(x, foot ? at - 1 : at + 1)) {
          for (let node = /** @type {Element | null} */ (hit); node && !looked.has(node); node = node.parentElement) {
            looked.add(node);
            if (line.contains(node) || (others && node.contains(hold)) || !stays(node)) continue;
            const box = node.getBoundingClientRect(), next = foot ? box.top : box.bottom;
            if (box.height > most || (foot ? next >= at : next <= at)) continue;
            at = next;
            more = true;
          }
        }
      }
    }
    return at;
  };
  /** The line with the caret, or what else has the focus. @param {number} most in px */
  const written = (most) => {
    const on = /** @type {Document} */ (line.getRootNode()).activeElement;
    if (!on || on === doc.body || line.contains(on)) return null;
    return caretBox(on, most, zoomed > 0);
  };

  const down = () => {
    if (!up) return;
    up = false;
    if (front.get(doc) === down) front.delete(doc);
    line.hidePopover();
    line.removeAttribute('popover');
    for (const name of OWN) /** @type {any} */ (line.style)[name] = '';
    hold.style.height = '';
    for (const node of /** @type {NodeListOf<HTMLElement>} */ (line.querySelectorAll(PRESSED))) {
      node.style.pointerEvents = '';
    }
  };
  const lift = () => {
    if (zoomed) [words, from] = [wordsIn(line), hold.getBoundingClientRect().left];
    const { left, right, width } = line.getBoundingClientRect(), high = win.getComputedStyle(hold).height;
    front.get(doc)?.();
    front.set(doc, down);
    up = true;
    shown = line.textContent ?? '';
    hold.style.height = high;
    line.setAttribute('popover', 'manual');
    // As wide as in its place at most, so that the words that were fitted there have the same lines.
    Object.assign(line.style, LIFTED, { inset: '0 auto auto 0', width: 'fit-content', maxWidth: `${width}px` });
    home = { left, right };
    line.showPopover();
  };
  const put = () => {
    const area = seen(), wide = area.right - area.left - 2 * AIR;
    const most = Math.floor((area.bottom - area.top) / 2), cap = zoomed ? most - 2 * AIR : most; // with its edge
    if (parseFloat(line.style.maxWidth) > wide) line.style.maxWidth = `${wide}px`;
    line.style.maxHeight = `${cap}px`;
    // Presses go through it, but for its own buttons, or where it must be scrolled.
    const full = line.scrollHeight > cap;
    Object.assign(line.style, { overflow: full ? 'auto' : 'visible', pointerEvents: full ? 'auto' : 'none' });
    for (const node of /** @type {NodeListOf<HTMLElement>} */ (line.querySelectorAll(PRESSED))) {
      node.style.pointerEvents = 'auto';
    }
    const { width, height } = line.getBoundingClientRect();
    const was = win.getComputedStyle(line).direction === 'rtl' ? home.right - width : home.left;
    const left = Math.max(area.left + AIR, Math.min(was, area.right - AIR - width));
    const span = { ...area, left, right: left + width };
    const pad = win.getComputedStyle(doc.documentElement).scrollPaddingTop;
    // An app can say how high its bar is. That counts from the window's top, which a keyboard can put out of sight.
    const said = /^[\d.]+px$/.test(pad) && parseFloat(pad) < area.top + most ? parseFloat(pad) : 0;
    const head = Math.max(edge(area, span, false), said) + AIR, foot = edge(area, span, true) - AIR - height;
    if (wide <= 0 || foot < head) return down();
    // Zoomed in, words without room, or that a style keeps on one line, are better in their place.
    const letter = zoomed && parseFloat(win.getComputedStyle(line).fontSize);
    if (zoomed && (wide < ROOM * letter || cap < 1.5 * letter
      || [...line.querySelectorAll('p')].some((node) => node.scrollWidth > node.clientWidth))) return down();
    const caret = written(most);
    const covers = (/** @type {number} */ top, on = caret) => !!on && top - AIR < on.bottom
      && top + height + AIR > on.top && left - AIR < on.right && left + width + AIR > on.left;
    /** Over the bar's own buttons. @param {number} top */
    const bars = (top) => zoomed > 0 && besideIn(hold).some((box) => covers(top, box));
    // It stays at its edge as long as it can. The caret goes first; `low` is for it alone.
    if (covers(low ? foot : head) && !covers(low ? head : foot)) low = !low;
    let [at, to] = low ? [foot, head] : [head, foot];
    if (bars(at) && !bars(to) && !covers(to)) at = to;
    if (zoomed && covers(at)) return down();
    line.style.inset = `${zoomed ? at : Math.round(at)}px auto auto ${left}px`;
  };

  /** @param {IntersectionObserverEntry} entry what is seen of the place, also in a part of the app that scrolls */
  const decide = ({ boundingClientRect: place, intersectionRect: part }) => {
    if (pressed || moving || !line.isConnected) return;
    const area = seen();
    const open = [...doc.querySelectorAll(DIALOG)].some((node) => node.getClientRects().length);
    if (!speaks() || !place.height || open) return down();
    const top = Math.max(part.top, edge(area, place, false, true));
    const bottom = Math.min(part.bottom, edge(area, place, true, true));
    // Zoomed in, the place is wider than what is seen, and its words can be beside it.
    if (zoomed && !up) words = wordsIn(line);
    else if (zoomed) for (const one of [home, words]) {
      one.left += place.left - from;
      one.right += place.left - from;
    }
    from = place.left;
    const beside = !!zoomed && (words.left < area.left - 1 || words.right > area.right + 1);
    // The place reaches 2 px over its row.
    if (!beside && part.width > 0 && bottom - top >= place.height - 3) {
      low = false;
      return down();
    }
    // It has given way to another editor's, until it has something new to say.
    if (!up && front.has(doc) && shown === line.textContent) return;
    if (!up) lift();
    put();
  };
  const watch = new win.IntersectionObserver((all) => decide(all[all.length - 1]), { threshold: [0, 0.5, 1] });
  /** Asks for what is seen of the place now. The place is asked about, never the line, which is somewhere else. */
  const look = () => {
    frame = 0;
    watch.disconnect();
    if (speaks()) watch.observe(hold);
    else down();
  };
  const queue = () => { frame ||= win.requestAnimationFrame(look); };
  /** Zoomed in, the line waits where it is until what is seen rests. Fitted to another scale, it goes back at once. */
  const moved = () => {
    const was = zoomed;
    zoomed = zoom();
    if (zoomed !== was) down();
    clearTimeout(still);
    moving = zoomed > 0;
    if (!moving) return queue();
    still = setTimeout(() => {
      moving = false;
      queue();
    }, REST);
  };
  const press = () => {
    clearTimeout(rest);
    pressed = true;
  };
  const release = () => {
    clearTimeout(rest);
    rest = setTimeout(() => {
      pressed = false;
      queue();
    }, REST);
  };
  const sized = win.ResizeObserver && new win.ResizeObserver(queue);
  sized?.observe(hold);
  const how = { capture: true, passive: true };
  /** @type {[EventTarget | null | undefined, string, () => void][]} */
  const heard = [[win, 'scroll', moved], [win, 'resize', moved], [eye, 'scroll', moved], [eye, 'resize', moved],
    [doc, 'focusin', queue], [doc, 'input', queue], [doc, 'keyup', queue],
    [doc, 'pointerdown', press], [doc, 'pointerup', release], [doc, 'pointercancel', release]];
  for (const [on, type, run] of heard) on?.addEventListener(type, run, how);
  queue();
  return {
    lower() {
      const was = up;
      down();
      return () => {
        if (was && speaks() && !moving) {
          lift();
          put();
        }
        queue();
      };
    },
    stop() {
      for (const [on, type, run] of heard) on?.removeEventListener(type, run, how);
      clearTimeout(rest);
      clearTimeout(still);
      win.cancelAnimationFrame(frame);
      watch.disconnect();
      sized?.disconnect();
      down();
    },
  };
}
