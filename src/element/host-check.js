// What goes wrong when a developer puts the editor in an app, in words that say what to do (docs/SDK.md). No message
// holds a setting's value or the page's words.
import { createM1Page } from '../model/m1-page.js';
import { migrateSection } from '../model/migrate-section.js';

/** How long an editor that is about to be destroyed may stay before the next one is refused, in ms. */
const PATIENCE = 500;
const TAKEN = 'This container already holds an editor, and two editors of one page refuse each other’s saves. '
  + 'Call `app.destroy()` on that one first, or give this one a container of its own.';
/** Which call to mount each editor came from. @type {WeakMap<Element, number>} */ const seats = new WeakMap();
let calls = 0;

/** The page an app gives by itself, or a starter. @param {{ section?: any, fields?: any, values?: any }} given */
export const localPage = ({ section, fields, values }) => structuredClone({ section: section ?? createM1Page(),
  fields, values: values ?? {}, rev: '0' });

/** One editor in a container at a time. A framework may mount, give that up and mount again before the first one is
 * ready, and destroy it once it is. So the later call waits a moment for it. The earlier one goes in when it comes
 * late: only its app knows whether it was given up. @param {Element} container */
export function takeSeat(container) {
  const mine = ++calls;
  let until = 0;
  const holds = (/** @type {(theirs: number) => boolean} */ which) =>
    [...container.children].some(child => which(seats.get(child) ?? mine));
  return {
    /** Something to wait for, or nothing when there is room. @returns {Promise<void> | null} */
    wait() {
      if (!holds(theirs => theirs < mine)) return null;
      until ||= Date.now() + PATIENCE;
      if (Date.now() >= until) throw new Error(TAKEN);
      return new Promise(done => { setTimeout(done, 20); });
    },
    sit(/** @type {Element} */ root) {
      seats.set(root, mine);
      container.append(root);
      const both = () => root.parentNode === container && holds(theirs => theirs > mine);
      if (both()) setTimeout(() => { if (both()) console.error(TAKEN); }, PATIENCE);
    },
  };
}

/** What is wrong with a section the editor can't read, the first three. An id or a key is named, never words, so a
 * finding that repeats what the page holds is cut to what it says about it. @param {unknown} section */
export function invalidSection(section) {
  /** @type {string[]} */ let found = [];
  try { migrateSection(section); } catch (error) {
    found = error.findings.map((/** @type {import('../model/types.js').Finding} */ { code, path, message }) => {
      const at = path.split('.').map(key => /^[\w-]{1,40}$/.test(key) ? key : '…').join('.');
      const quotes = ['frame-name', 'place-orphan', 'relation-block', 'rel'].includes(code);
      return `${path ? at : 'section'}: ${quotes ? 'it ' + message.slice(message.lastIndexOf('is not ')) : message}`;
    });
  }
  if (found.length > 3) found.splice(3, Infinity, `and ${found.length - 3} more`);
  return new Error(`Invalid editor section. ${found.join('; ')}. docs/SDK.md shows a whole section.`);
}

/** One line in the console when the page lacks styles or parts. It asks a while after the page has loaded, as an app
 * may load them late. @param {Element} root @param {Element} editor @returns {() => void} stops asking */
export function tellIfBare(root, editor) {
  const doc = root.ownerDocument, win = doc.defaultView;
  let timer = 0;
  const ask = () => { timer = win.setTimeout(() => {
    if (!root.isConnected) return;
    const style = win.getComputedStyle(editor);
    const parts = new Set([...root.querySelectorAll('*')].map(({ localName }) => localName)
      .filter(name => name.startsWith('ui-') && !win.customElements.get(name)));
    const lacks = [!style.getPropertyValue('--editor-unit') && 'the layout styles (`@agility/editor/css`)',
      !style.getPropertyValue('--ui-background') && 'BarkUI’s styles',
      parts.size && `BarkUI’s parts (${[...parts].join(', ')})`].filter(Boolean).join(' and ');
    if (lacks) win.console.warn(`Agility: this page lacks ${lacks}, so the editor looks wrong or can’t be used. `
      + 'Load them as docs/SDK.md says under “Mount a workspace”.');
  }, 2000); };
  if (doc.readyState === 'complete') ask();
  else win.addEventListener('load', ask, { once: true });
  return () => { win.removeEventListener('load', ask); win.clearTimeout(timer); };
}
