// Check page's answer, for an author who has gone on meanwhile: the check takes seconds. One who has done nothing since
// the press is taken to the result (../chrome/standalone-proof.js). One who has scrolled, pressed or typed stays where
// they are: the bar's place for words (../chrome/said-place.js) says how it went, and until the result is seen, Check
// page in the header is Show result.
import { NOTHING_TO_CHECK } from '../chrome/bar.js';
import { putSaid, saidPlace, sayIn } from '../chrome/said-place.js';

const ACTS = ['pointerdown', 'wheel', 'touchmove', 'keydown'];
const FAILED = 'Couldn’t check', CLEAN = 'Clean on Web, Email and Terminal';
const isClean = (/** @type {string} */ part) => part.startsWith('Clean') && !part.endsWith('with gaps');

/** What the bar says of a result, and the same for little room, where it fits the line the bar keeps free: a second
 * would push the page down. Of several parts the short one has the first that found something.
 * @param {string} how the result's first line @param {number} fixes how many things are listed to fix */
export function wordsFor(how, fixes) {
  if (how === FAILED) return ['Check page couldn’t finish', 'Check page couldn’t finish.'];
  if (how === NOTHING_TO_CHECK) return [how.replace(/\.$/, ''), 'Nothing to check yet.'];
  const all = how === 'Blocked' && fixes ? `${fixes} ${fixes === 1 ? 'thing' : 'things'} to fix` : how;
  const parts = all.split(' · '), rest = parts.filter((part) => !isClean(part));
  const first = rest.find((part) => !part.endsWith(' not checked')) ?? rest[0] ?? parts[0];
  const few = first.replace(/^Clean .*, with gaps$/, 'Gaps on Web').replace(/ from Web$|, with gaps$/, '');
  const more = rest.length > 1 || /^\d.*, with gaps$/.test(first);
  const short = all === CLEAN ? 'All clean' : `${few}${more ? ', and more' : ''}`;
  return [`Check page is done: ${all}`, `Checked. ${short}.`];
}

/** Call before the page boots, so a press on Show result comes here first. @param {Document} doc
 * @param {HTMLElement} editor */
export function mountCheckDone(doc, editor) {
  const win = /** @type {Window & typeof globalThis} */ (doc.defaultView);
  const [check, result, state] = ['check', 'proof-status', 'proof-state'].map((id) => doc.getElementById(id));
  const button = check?.querySelector('button');
  if (!check || !button || !result || !state) return;
  const { textContent: label, title } = button;
  let acted = false, y = 0, told = '', placed = false;
  const act = (/** @type {Event} */ event) => { acted ||= !(/** @type {KeyboardEvent} */ (event).repeat); };
  for (const type of ACTS) win.addEventListener(type, act, { capture: true, passive: true });
  const words = doc.createElement('p');
  words.dataset.slot = 'agility-check-done';
  words.style.margin = '0';

  /** Says `text` and offers the result, or takes both back. The button keeps its size, so nothing in the header moves.
   * @param {string} text @param {string} [short] */
  const tell = (text, short = '') => {
    if (text === told) return;
    // Read out when it comes. A count that changes is said by the summary beside the surfaces.
    words.toggleAttribute('data-quiet', !!told);
    told = text;
    sayIn(words, text, { short });
    Object.assign(button.style, text ? { inlineSize: `${button.getBoundingClientRect().width}px`, paddingInline: '0' }
      : { inlineSize: '', paddingInline: '' });
    button.textContent = text ? 'Show result' : label;
    button.title = text ? 'Go to what Check page found' : title;
    if (!text && doc.activeElement !== result) result.removeAttribute('aria-live');
  };

  /** What the result says now: the one place its count is kept. */
  const follow = () => {
    const [text, short] = wordsFor(state.textContent ?? '', doc.querySelectorAll('#proof-issues > li').length);
    tell(`${text}. The result is at the bottom of the page.`, short);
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
    // In the window it is read where it stands, and said by its own region. So it is where the bar can't say it.
    if (top + bottom >= 0 && top + bottom <= 2 * win.innerHeight) return;
    // An answer to the press: an open text's hint, an answer too, comes back once this one goes.
    if (!editor.isConnected || !saidPlace(editor)) return;
    placed ||= putSaid(editor, [words], 'answer', { fits: true, empty: () => tell('') });
    result.setAttribute('aria-live', 'off'); // The bar says it, once.
    queueMicrotask(follow);
  });
  // The result is seen, or an edit or a new check has cleared it. Until then its count can change, as with the
  // Terminal's width.
  new win.IntersectionObserver((seen) => { if (seen.at(-1)?.isIntersecting) tell(''); }, { threshold: 0.5 })
    .observe(state);
  new win.MutationObserver(() => {
    if (told) result.getAttribute('tabindex') === '0' ? follow() : tell('');
  }).observe(result, { subtree: true, childList: true, characterData: true, attributeFilter: ['tabindex'] });
}
