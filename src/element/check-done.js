// Check page's answer. The page never moves for it, nor does the focus: the author stays where they are. The bar's
// place for words (../chrome/said-place.js) says how it went, and until the result is seen, Check page in the header is
// Show result, which goes there when the author wants to. A check that couldn't finish has no result to show: there the
// button stays Check page, and trying again is one press.
import { NOTHING_TO_CHECK } from '../chrome/bar.js';
import { topRoom } from '../chrome/calm-bar.js';
import { putSaid, saidPlace, sayIn } from '../chrome/said-place.js';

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
  let told = '', placed = false, leads = false, wide = 0;
  const words = doc.createElement('p');
  words.dataset.slot = 'agility-check-done';
  words.style.margin = '0';

  /** Says `text` and offers the result, if there is one, or takes both back. The button keeps the size it was pressed
   * in, so nothing in the header moves: where there is little room it may have given way to Publish request since.
   * @param {string} text @param {string} [short] */
  const tell = (text, short = '') => {
    if (text === told) return;
    // Read out when it comes. A count that changes is said by the summary beside the surfaces.
    words.toggleAttribute('data-quiet', !!told);
    told = text;
    sayIn(words, text, { short });
    leads = !!text && state.textContent !== FAILED;
    Object.assign(button.style, leads && wide ? { minInlineSize: `${wide}px`, paddingInline: '0' }
      : { minInlineSize: '', paddingInline: '' });
    button.textContent = leads ? 'Show result' : label;
    button.title = leads ? 'Go to what Check page found' : title;
    if (!text && doc.activeElement !== result) result.removeAttribute('aria-live');
  };

  /** What the result says now: the one place its count is kept. */
  const follow = () => {
    const [text, short] = wordsFor(state.textContent ?? '', doc.querySelectorAll('#proof-issues > li').length);
    tell(`${text}. The result is at the bottom of the page.`, short);
  };

  // The second press of a double-click on Check page asks for nothing more, though the answer has come between them.
  check.addEventListener('click', (event) => {
    if (told && event.detail > 1) event.stopImmediatePropagation();
  }, true);
  check.addEventListener('action', (event) => {
    if (!leads) {
      wide = button.getBoundingClientRect().width;
      return;
    }
    event.stopImmediatePropagation();
    result.focus(/** @type {FocusOptions} */ ({ preventScroll: true, focusVisible: true }));
    const tall = result.getBoundingClientRect().height > win.innerHeight;
    result.scrollIntoView({ block: tall ? 'start' : 'nearest', behavior: 'instant' });
    tell('');
  });
  // Told just before the result is written.
  result.addEventListener('bp-agility:result', () => {
    const { top, bottom } = state.getBoundingClientRect();
    // In the window, but not behind the row at its top, it is read where it stands, and said by its own region. So it
    // is where the bar can't say it.
    if (top + bottom >= 2 * topRoom(win) && top + bottom <= 2 * win.innerHeight) return;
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
