// Check page's answer, for an author who has gone on meanwhile: the check takes seconds. One who has done nothing since
// the press is taken to the result (../chrome/standalone-proof.js). One who has scrolled, pressed or typed stays where
// they are: the note beside the canvas says how it went, and until the result is seen, Check page in the header is
// Show result.
import { sayKey } from './key-note.js';

const ACTS = ['pointerdown', 'wheel', 'touchmove', 'keydown'];
/** The note may lie over words where a page has no gap: read, it goes with the next act. The button stays. */
const READ_MS = 10000;

/** Call before the page boots, so a press on Show result comes here first. @param {Document} doc
 * @param {HTMLElement} editor */
export function mountCheckDone(doc, editor) {
  const win = /** @type {Window & typeof globalThis} */ (doc.defaultView);
  const [check, result, state] = ['check', 'proof-status', 'proof-state'].map((id) => doc.getElementById(id));
  const button = check?.querySelector('button');
  if (!check || !button || !result || !state) return;
  const { textContent: label, title } = button;
  let acted = false, y = 0, told = '', since = 0;
  const canvas = () => /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot=agility-canvas]'));
  /** Empties the note, unless it says something else by now. */
  const hush = () => {
    if (told && editor.querySelector('[data-slot=agility-key-note]')?.textContent === told) sayKey(canvas(), '');
  };
  const act = (/** @type {Event} */ event) => {
    acted ||= !(/** @type {KeyboardEvent} */ (event).repeat);
    if (Date.now() - since > READ_MS) hush();
  };
  for (const type of ACTS) win.addEventListener(type, act, { capture: true, passive: true });

  /** Says `text` and offers the result, or takes both back. The button keeps its size, so nothing in the header moves.
   * @param {string} text */
  const tell = (text) => {
    if (text === told) return;
    if (text) sayKey(canvas(), text);
    else hush();
    told = text;
    since = Date.now();
    Object.assign(button.style, text ? { inlineSize: `${button.getBoundingClientRect().width}px`, paddingInline: '0' }
      : { inlineSize: '', paddingInline: '' });
    button.textContent = text ? 'Show result' : label;
    button.title = text ? 'Go to what Check page found' : title;
    if (!text && doc.activeElement !== result) result.removeAttribute('aria-live');
  };

  check.addEventListener('action', (event) => {
    if (!told) { acted = false; y = win.scrollY; return; }
    event.stopImmediatePropagation();
    result.focus(/** @type {FocusOptions} */ ({ preventScroll: true, focusVisible: true }));
    const tall = result.getBoundingClientRect().height > win.innerHeight;
    result.scrollIntoView({ block: tall ? 'start' : 'nearest', behavior: 'instant' });
    tell('');
  });
  // Asked just before the result is written: may focus and the page go to it? Its detail: focus is on nothing else.
  result.addEventListener('bp-agility:result', (event) => {
    if (!acted && win.scrollY === y && /** @type {CustomEvent} */ (event).detail) return;
    event.preventDefault();
    const { top, bottom } = state.getBoundingClientRect();
    // In the window it is read where it stands, and said by its own region.
    if (top + bottom >= 0 && top + bottom <= 2 * win.innerHeight) return;
    result.setAttribute('aria-live', 'off'); // The note says it, once.
    queueMicrotask(() => {
      const fixes = doc.querySelectorAll('#proof-issues > li').length, how = state.textContent ?? '';
      const found = how === 'Blocked' && fixes ? `${fixes} ${fixes === 1 ? 'thing' : 'things'} to fix` : how;
      const done = how === 'Couldn’t check' ? 'Check page couldn’t finish' : `Check page is done: ${found}`;
      tell(`${done.replace(/\.$/, '')}. The result is at the bottom of the page.`);
    });
  });
  // The result is seen, or an edit or a new check has cleared it.
  new win.IntersectionObserver((seen) => { if (seen.at(-1)?.isIntersecting) tell(''); }, { threshold: 0.5 })
    .observe(state);
  new win.MutationObserver(() => { if (result.getAttribute('tabindex') !== '0') tell(''); })
    .observe(result, { attributes: true, attributeFilter: ['tabindex'] });
}
