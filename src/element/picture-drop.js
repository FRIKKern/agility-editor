// A picture file dragged in from the computer, or pasted. Dropped on a picture it takes that one's place; on anything
// else in the page it becomes a new picture after that block, as + Block adds one. A pasted one goes to the chosen
// block in the same way, or below the text that is open (picture-new.js). One that takes another's place goes the same
// road as Choose image…: the file is put in that button's own file field. A frame or a line shows where it will land,
// and the words beside it say what will happen or why nothing will.
// A file or an address dropped where it can't be used is answered, and not left to the browser, which would open it: in
// a new tab at best, and in place of the editor at worst. A box that takes words, or a file field, takes its own.
import { isTextInput } from '../canvas/canvas-focus.js';
import { templateGroupAt } from '../core/block-templates.js';
import { kindIssue } from '../chrome/image-file.js';
import { picturePage } from '../chrome/picture-page.js';
import { shortOf, withShort } from '../chrome/said-fit.js';
import { locked } from '../chrome/save-lock.js';
import { belowWords } from './below-words.js';
import { dragFrames } from './drag-frames.js';
import { dropMark } from './drop-mark.js';
import { sayKey } from './key-note.js';
import { pasteWords } from './paste-words.js';
import { newPictures } from './picture-new.js';

/** @typedef {import('./bp-agility.js').BpAgility} BpAgility */
/** @typedef {import('./drop-mark.js').Aim} Aim */

const PANEL = '[data-slot=agility-block-inspector]', FILE = `${PANEL} input[type=file]`;
const CHOOSE = `${PANEL} ui-button[aria-label="Choose image…"] [data-slot=button]`;
const FIELDS = `${PANEL} [data-block-type=figure]`, BLOCK = '[data-slot=agility-block]';
const TEXT = '[data-slot=agility-text]', OPEN = `${TEXT}, [aria-label="Edit paragraph"][role=group]`;
export const WORDS = {
  replace: 'Replace this picture', after: 'New picture here',
  several: 'Drop one picture at a time.', oneOnly: 'Paste one picture at a time.',
  elsewhere: withShort('Drop the picture on the page, on a picture or below a block.', 'Drop the picture on the page.'),
  locked: withShort('The page can’t be changed right now, so the picture was not added.',
    'Not added: the page can’t be changed now.'),
  bound: withShort('This picture is filled from a field. Stop filling the block to choose another picture here.',
    'Filled from a field. Stop filling it first.'),
  link: withShort('That is an address, not a file. Save the picture to your computer and drop it here, or paste its '
    + 'address in Image URL.', 'That is an address. Save the picture first.'),
  choose: withShort('Choose a block on the page first, then paste. Or drop the file where you want it.',
    'Choose a block on the page first.'),
  busy: withShort('The picture was not added: finish or cancel the text that is open first.',
    'Not added: finish the open text first.'),
  replaced: withShort('The picture was not added, since the page was replaced.', 'Not added: the page was replaced.'),
  failed: 'The picture was not added. Try again.',
};
/** Whether words can be put in now where a drop or a paste landed: not in a box that is only shown.
 * @param {Element} at */
const takesWords = (at) => Boolean(at.closest?.(':read-write'));
const isPicture = (/** @type {any} */ block) => block?.type === 'figure' || block?.type === 'image';

/** @param {Document} doc @param {BpAgility} editor */
export function mountPictureDrop(doc, editor) {
  const win = /** @type {Window & typeof globalThis} */ (doc.defaultView);
  const canvas = () => /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot=agility-canvas]'));
  const say = (/** @type {string} */ words) => sayKey(canvas(), words, { short: shortOf(words) });
  const { mark } = picturePage(doc, doc.body); // which page this is (picture-page.js)
  const { bring } = newPictures(doc, editor, say);
  const shown = dropMark(doc), frames = dragFrames(doc);
  /** Something dragged from this page itself (a picture, a link) is not ours to take. */ let own = false;
  /** What the drag last came into: it has left the page when it leaves that. @type {EventTarget | null} */ let over;
  let idle = 0;
  /** The last picture dropped or pasted. One before it that still waits for a text to finish gives way. */
  let latest = 0;

  /** The block a point belongs to: the one under it, or beside a block, the last one that starts above it.
   * @param {Element} under @param {number} y @returns {Element | undefined} */
  function blockAt(under, y) {
    const hit = under.closest(BLOCK);
    if (hit) return hit;
    const all = [...canvas()?.querySelectorAll(BLOCK) ?? []];
    return all.filter((block) => block.getBoundingClientRect().top <= y)
      .sort((a, b) => a.getBoundingClientRect().bottom - b.getBoundingClientRect().bottom).at(-1) ?? all[0];
  }

  /** What dropping here would do. @param {DragEvent} event @returns {Aim} */
  function aim(event) {
    const no = (/** @type {string} */ words) => /** @type {Aim} */ ({ does: 'no', words });
    const { types, items } = /** @type {DataTransfer} */ (event.dataTransfer);
    if (!types.includes('Files')) return no(WORDS.link);
    const files = [...items].filter(({ kind }) => kind === 'file');
    if (files.length > 1) return no(WORDS.several);
    if (locked(editor) || !editor.section) return no(WORDS.locked);
    const under = /** @type {Element} */ (event.target), blocks = editor.section.blocks;
    const chosen = under.closest?.(FIELDS) ? blocks.find(({ id }) => id === editor.selected[0]) : undefined;
    const at = chosen ? under.closest(FIELDS) : canvas()?.contains(under) ? blockAt(under, event.clientY) : undefined;
    const index = blocks.findIndex(({ id }) => id === (chosen?.id ?? at?.getAttribute('data-block-id')));
    if (!at || index < 0) return no(WORDS.elsewhere);
    const { id } = blocks[index], over = chosen || under.closest(BLOCK) === at;
    if (over && isPicture(blocks[index]) && !under.closest(`${TEXT}[data-draft]`))
      return blocks[index].binding == null ? { does: 'replace', words: WORDS.replace, id, at } : no(WORDS.bound);
    // The parts of one layout stay together, as + Block keeps them.
    const last = templateGroupAt(blocks, index).at(-1) ?? id;
    return { does: 'after', words: WORDS.after, id,
      at: canvas()?.querySelector(`[data-block-id="${CSS.escape(last)}"]`) ?? at };
  }

  /** @param {Aim | null} to @param {DragEvent} [event] */
  function show(to, event) {
    win.clearTimeout(idle);
    if (!to || !event) return shown.hide();
    frames.off(); // until the pointer itself moves in the page again
    // A file held still goes on asking several times a second. One that stopped has left without a word.
    idle = win.setTimeout(() => show(null), 3000);
    shown.show(to, event);
  }

  /** Chooses the block. A text that is open is finished first, as when the author presses anywhere else. One that can't
   * be finished keeps its words, and nothing is added. @param {string} id @param {number} turn
   * @param {boolean} [below] the block that ends its words, when `id` is the one the text is open in
   * @returns {Promise<string | null>} why not, '' when it is chosen, or null when a later picture took over */
  async function choose(id, turn, below) {
    const ids = () => editor.section?.blocks.map((block) => block.id) ?? [], before = ids();
    const open = () => canvas()?.querySelector(OPEN), page = mark(), writing = doc.activeElement;
    if (open()) {
      // A text stays open while its window is not the one in use, as it isn't during a drag from the desktop.
      win.focus();
      if (writing?.closest(OPEN)) /** @type {HTMLElement} */ (writing).blur();
      for (let n = 0; n < 10 && open(); n++) await new Promise((done) => win.setTimeout(done, 50));
    }
    if (turn !== latest) return null;
    if (open()) return WORDS.busy;
    if (mark() !== page) return WORDS.replaced;
    if (locked(editor)) return WORDS.locked;
    if (below) id = belowWords(id, before, ids());
    return editor.focusBlock(id) && editor.selected[0] === id ? '' : WORDS.failed;
  }

  /** The same road as Choose image…, for this block. @param {string} id @param {File} file @param {number} turn */
  async function give(id, file, turn) {
    const why = await choose(id, turn), input = /** @type {HTMLInputElement | null} */ (doc.querySelector(FILE));
    if (why === null) return;
    if (why || !input) return say(why || WORDS.failed);
    // From the button, as if it had been pressed: the empty description is then next (picture-jobs.js).
    /** @type {HTMLElement | null} */ (doc.querySelector(CHOOSE))?.focus({ preventScroll: true });
    const one = new win.DataTransfer();
    one.items.add(file);
    input.files = one.files;
    input.dispatchEvent(new win.Event('change', { bubbles: true }));
  }

  /** @param {string} after @param {File} file @param {number} turn @param {boolean} [below] as in `choose` */
  async function add(after, file, turn, below) {
    const why = await choose(after, turn, below);
    if (why === null) return;
    if (why) return say(why);
    await bring(editor.selected[0], file);
  }

  /** Files and addresses from outside, but for what a box or a file field takes itself. @param {DragEvent} event */
  function ours(event) {
    const types = event.dataTransfer?.types ?? [], at = /** @type {Element} */ (event.target);
    if (types.includes('Files')) return !at.closest?.('input[type=file]');
    return !own && types.includes('text/uri-list') && !takesWords(at);
  }

  win.addEventListener('dragstart', (event) => { own = !event.defaultPrevented; });
  for (const type of ['dragend', 'pointerdown']) win.addEventListener(type, () => { own = false; }, true);
  for (const type of /** @type {const} */ (['dragenter', 'dragover'])) {
    win.addEventListener(type, (event) => {
      if (!ours(event)) return own ? undefined : show(null);
      event.preventDefault();
      over = event.target;
      /** @type {DataTransfer} */ (event.dataTransfer).dropEffect = 'copy';
      show(aim(event), event);
    });
  }
  win.addEventListener('dragleave', ({ target }) => { if (target === over) show(null); });
  win.addEventListener('drop', (event) => {
    show(null);
    if (!ours(event)) return;
    event.preventDefault();
    const to = aim(event), [file, more] = /** @type {DataTransfer} */ (event.dataTransfer).files;
    if (to.does === 'no' || !to.id) return say(to.words);
    if (!file || more) return say(more ? WORDS.several : WORDS.link);
    const wrong = kindIssue(file);
    if (wrong) return say(wrong);
    if (to.does === 'replace') return void give(to.id, file, ++latest);
    // A new paragraph has no block yet: its text is open in the block above it, and the picture comes below both.
    const text = canvas()?.querySelector(OPEN)?.closest(BLOCK)?.getAttribute('data-block-id');
    void add(to.id, file, ++latest, text === to.id);
  });

  doc.addEventListener('paste', (event) => {
    const [file, more] = event.clipboardData?.files ?? [], target = /** @type {Element} */ (event.target);
    if (!file || event.defaultPrevented) return;
    // Only the inline canvas text takes a picture below it. Form and panel fields take their own paste.
    if (!target.matches(TEXT) && isTextInput(event)) {
      if (!event.clipboardData?.getData('text/plain')) say(WORDS.choose);
      return;
    }
    if (pasteWords(event)) return;
    event.preventDefault();
    if (more) return say(WORDS.oneOnly);
    if (locked(editor) || !editor.section) return say(WORDS.locked);
    const text = target.closest(OPEN), { selected } = editor;
    const id = text ? text.closest(BLOCK)?.getAttribute('data-block-id')
      : selected.length > 1 ? '' : selected[0];
    const block = editor.section.blocks.find((one) => one.id === id);
    if (!id || !block) return say(WORDS.choose);
    // A caption that is open is a text: its picture stays.
    const replaces = !text && isPicture(block);
    if (replaces && block.binding != null) return say(WORDS.bound);
    const wrong = kindIssue(file);
    if (wrong) return say(wrong);
    if (replaces) void give(id, file, ++latest);
    else void add(id, file, ++latest, Boolean(text));
  });
}
