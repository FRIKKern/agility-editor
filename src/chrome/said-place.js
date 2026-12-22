// The one place where the page says something about what the author just did. It is the last thing in the bar: beside
// the buttons where there is room, else on a line of its own under them. It has its height also when nothing is said,
// so nothing moves when it speaks, and it lies over no words and no controls. Scrolled past, it stands at the top of
// the window, with the page under it.

const HOLD = 'flex:1 1 20rem;min-width:0;order:2;align-self:center;min-height:1.25rem';
const LINE = 'display:grid;align-items:center;font-size:0.875rem;line-height:1.25rem;color:var(--ui-foreground);';
const TOP = 'position:fixed;top:0;z-index:3;box-sizing:border-box;padding-block:6px;background:var(--ui-background);';

/** Keeps the line in view when its place in the bar has scrolled out at the top, and keeps the room it takes there
 * free for a block that is scrolled to. @param {HTMLElement} hold @param {HTMLElement} line */
function follow(hold, line) {
  const { documentElement: root, defaultView: win } = hold.ownerDocument;
  if (!win?.IntersectionObserver) return;
  let away = false;
  new win.IntersectionObserver((seen) => {
    const { width, top } = seen[seen.length - 1].boundingClientRect, was = away;
    away = width > 0 && top < 0;
    if (away === was) return;
    line.style.cssText = LINE + (away ? `${TOP}width:${hold.clientWidth}px` : '');
    root.style.scrollPaddingTop = away ? `${line.offsetHeight}px` : '';
  }, { threshold: [0, 0.5, 1] }).observe(hold);
}

/** Where words go in `editor`, made the first time; null for an editor without a bar.
 * @param {Element | null} editor @returns {HTMLElement | null} */
export function saidPlace(editor) {
  const bar = editor?.querySelector('[data-slot="agility-bar"]');
  if (!bar) return null;
  let line = /** @type {HTMLElement | null} */ (bar.querySelector('[data-slot="agility-said-line"]'));
  if (line) return line;
  const hold = /** @type {HTMLElement} */ (bar.ownerDocument.createElement('div'));
  hold.dataset.slot = 'agility-said';
  hold.style.cssText = HOLD;
  line = /** @type {HTMLElement} */ (bar.ownerDocument.createElement('div'));
  line.dataset.slot = 'agility-said-line';
  line.style.cssText = LINE;
  hold.append(line);
  bar.append(hold);
  follow(hold, line);
  return line;
}

const CUT = 'overflow:hidden;text-overflow:ellipsis;white-space:pre;min-width:0;flex:0 ';

/** Writes `text` on one line in `node`. Where it doesn't fit, a block's quoted name is cut first, then the end. The
 * whole sentence stays in the page for a screen reader. @param {HTMLElement} node @param {string} text */
export function writeLine(node, text) {
  node.textContent = text;
  if (!text || !node.replaceChildren) return;
  const [, start = '', name = '', end = text] = /^([^“]*“)(.*)(”[^”]*)$/s.exec(text) ?? [];
  node.style.cssText = 'display:flex;min-width:0;margin:0';
  node.replaceChildren(...[[start, '0'], [name, '1000'], [end, '1']].filter(([part]) => part).map(([part, shrink]) => {
    const span = node.ownerDocument.createElement('span');
    span.style.cssText = CUT + shrink + ' auto';
    span.textContent = part;
    return span;
  }));
}
