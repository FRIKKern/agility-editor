// What scripts/dev-said-in-sight.test.mjs asks the page: to say something, and how the line looks there.
import { EDITOR } from './dev-editor-tab.mjs';

/** The canvas in the page under test. */
export const CANVAS = `document.querySelector('[data-slot=agility-canvas]')`;
/** Has the bar say something, as a key does. */
export const say = (/** @type {string} */ words) => `import('/editor/element/key-note.js').then(({ sayKey }) =>
  sayKey(${CANVAS}, ${JSON.stringify(words)}))`;
/** The line as an eye meets it, and where the page stands. */
export const LOOK = `(() => {
  const line = document.querySelector('[data-slot=agility-said-line]'), hold = line.parentElement;
  const part = [...line.children].find((box) => box.checkVisibility() && box.textContent.trim());
  const words = part?.querySelector('p'), r = words?.getBoundingClientRect(), presses = line.style.pointerEvents;
  line.style.pointerEvents = 'auto';
  const hit = r && document.elementFromPoint(r.left + 6, (r.top + r.bottom) / 2);
  line.style.pointerEvents = presses;
  const text = document.querySelector('[data-slot=agility-text]')?.getBoundingClientRect();
  const over = r && document.elementFromPoint(r.left + 6, (r.top + r.bottom) / 2);
  return { words: words?.textContent ?? '', up: line.matches(':popover-open'), top: r?.top, bottom: r?.bottom,
    left: r?.left, right: r?.right,
    whole: !!r && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth
      && words.scrollWidth <= words.clientWidth + 1,
    over: !!hit && line.contains(hit), through: !!over && !line.contains(over),
    y: scrollY + document.querySelector('main').scrollTop + ${EDITOR}.scrollTop,
    canvas: ${CANVAS}.getBoundingClientRect().top,
    hold: hold.offsetHeight,
    place: hold.getBoundingClientRect().top, text: text && [text.top, text.bottom],
    sides: text && [text.left, text.right], read: window.read }; })()`;
/** The app's own header: it neither is fixed nor sticks. */
export const HEAD = `const top = document.createElement('div');
  top.id = 'app-head';
  top.innerHTML = '<button>Back</button> The app <button>Save</button>';
  top.style.cssText = 'block-size:64px;background:gold;color:black';
  document.body.prepend(top);
  document.querySelector('#publish').hidden = true;`;
