// A picture file dragged in from the computer, or pasted. Dropped on a picture it takes that one's place; on anything
// else in the page it becomes a new picture after that block, as + Block adds one. From there it goes the same road as
// Choose image…: the file is put in that button's own file field. A frame or a line shows where it will land, and the
// words beside it say what will happen or why nothing will.
// No file or address dropped anywhere on the page is ever left to the browser, which would open it: in a new tab at
// best, and in place of the editor at worst.
import { instantiateTemplate, templateGroupAt } from '../core/block-templates.js';
import { kindIssue } from '../chrome/image-file.js';
import { insertionOps } from '../chrome/palette-insertion.js';
import { picturePage } from '../chrome/picture-page.js';
import { locked } from '../chrome/save-lock.js';
import { sayKey } from './key-note.js';

/** @typedef {import('./bp-agility.js').BpAgility} BpAgility */
/** @typedef {{ does: 'replace' | 'after' | 'no', words: string, id?: string, at?: Element }} Aim */

const PANEL = '[data-slot=agility-block-inspector]', FILE = `${PANEL} input[type=file]`;
const CHOOSE = `${PANEL} ui-button[aria-label="Choose image…"] [data-slot=button]`;
const FIELDS = `${PANEL} [data-block-type=figure]`, BLOCK = '[data-slot=agility-block]';
const OPEN = '[data-slot=agility-text], [aria-label="Edit paragraph"][role=group]';
export const WORDS = {
  replace: 'Replace this picture', after: 'New picture here',
  several: 'Drop one picture at a time.', oneOnly: 'Paste one picture at a time.',
  elsewhere: 'Drop the picture on the page, on a picture or below a block.',
  locked: 'The page can’t be changed right now, so the picture was not added.',
  bound: 'This picture is filled from a field. Stop filling the block to choose another picture here.',
  link: 'That is an address, not a file. Save the picture to your computer and drop it here, or paste its address '
    + 'in Image URL.',
  choose: 'Choose a picture on the page first, then paste. Or drop the file where you want it.',
  busy: 'The picture was not added: finish or cancel what is open first.',
};
const MARK = 'position:fixed;z-index:4;pointer-events:none;box-sizing:border-box;border:0 solid var(--ui-foreground)';
const LABEL = 'position:absolute;margin:0;max-inline-size:min(22rem,80vw);inline-size:max-content;font-size:0.875rem;'
  + 'padding:calc(var(--ui-spacing)*1.5) calc(var(--ui-spacing)*3);background-color:var(--ui-foreground);'
  + 'color:var(--ui-background);outline:3px solid var(--ui-background);';
// On the line itself, in its middle; in the corner of a frame; beside the pointer.
const ON_LINE = 'left:50%;top:0;transform:translate(-50%,-50%)', IN_CORNER = 'left:0;top:0';

/** Whether words can be put in what a drop or a paste landed on. @param {Element} at */
const takesWords = (at) => Boolean(at.closest?.(`input, textarea, [role=textbox], ${OPEN}`));
const isPicture = (/** @type {any} */ block) => block?.type === 'figure' || block?.type === 'image';

/** @param {Document} doc @param {BpAgility} editor */
export function mountPictureDrop(doc, editor) {
  const win = /** @type {Window & typeof globalThis} */ (doc.defaultView);
  const canvas = () => /** @type {HTMLElement | null} */ (editor.querySelector('[data-slot=agility-canvas]'));
  const say = (/** @type {string} */ words) => sayKey(canvas(), words);
  const { mark } = picturePage(doc, doc.body); // which page this is (picture-page.js)
  const frame = doc.createElement('div'), label = frame.appendChild(doc.createElement('p'));
  frame.dataset.slot = 'agility-drop-mark';
  frame.setAttribute('aria-hidden', 'true');
  /** Something dragged from this page itself (a picture, a link) is not ours to take. */ let own = false;
  /** What the drag last came into: it has left the page when it leaves that. @type {EventTarget | null} */ let over;
  let idle = 0;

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
    if (over && isPicture(blocks[index]))
      return blocks[index].binding == null ? { does: 'replace', words: WORDS.replace, id, at } : no(WORDS.bound);
    // The parts of one layout stay together, as + Block keeps them.
    const last = templateGroupAt(blocks, index).at(-1) ?? id;
    return { does: 'after', words: WORDS.after, id,
      at: canvas()?.querySelector(`[data-block-id="${CSS.escape(last)}"]`) ?? at };
  }

  /** @param {Aim | null} to @param {DragEvent} [event] */
  function show(to, event) {
    win.clearTimeout(idle);
    if (!to || !event) return frame.remove();
    // A file held still goes on asking several times a second. One that stopped has left without a word.
    idle = win.setTimeout(() => show(null), 3000);
    const box = to.at?.getBoundingClientRect(), { innerWidth: wide, innerHeight: high } = win;
    // Kept inside the window, so a tall picture's frame and words are seen whole. Its edge in the page's own colour
    // keeps it apart from a chosen block's frame right beside it.
    const edge = (/** @type {number} */ value, /** @type {number} */ most) => Math.min(Math.max(value, 4), most);
    const place = { left: event.clientX + 16, top: event.clientY + 16, right: 0, bottom: 0 }; // words alone
    if (box && to.does === 'replace') Object.assign(place, { left: edge(box.left, wide), top: edge(box.top, high - 48),
      right: edge(box.right, wide - 4), bottom: edge(box.bottom, high - 4) });
    if (box && to.does === 'after') Object.assign(place, { left: edge(box.left, wide), top: edge(box.bottom, high - 48),
      right: edge(box.right, wide - 4), bottom: edge(box.bottom, high - 48) + 6 });
    if (to.does === 'no') place.left = edge(place.left, Math.max(4, wide - 360));
    frame.style.cssText = `${MARK};left:${place.left}px;top:${edge(place.top, high - 72)}px;`
      + `outline:${to.does === 'no' ? 0 : '3px solid var(--ui-background)'};`
      + `width:${Math.max(0, place.right - place.left)}px;height:${Math.max(0, place.bottom - place.top)}px;`
      + `border-width:${to.does === 'replace' ? '4px' : to.does === 'after' ? '6px 0 0' : 0}`;
    label.style.cssText = LABEL + (to.does === 'after' ? ON_LINE : IN_CORNER);
    frame.dataset.does = to.does;
    if (label.textContent !== to.words) label.textContent = to.words;
    if (!frame.isConnected) doc.body.append(frame);
  }

  /** Chooses the block. A text that is open is finished first, as when the author presses anywhere else. One that can't
   * be finished keeps its words, and nothing is added. @param {string} id */
  async function choose(id) {
    const open = () => canvas()?.querySelector(OPEN), page = mark(), writing = doc.activeElement;
    if (open()) {
      // A text stays open while its window is not the one in use, as it isn't during a drag from the desktop.
      win.focus();
      if (writing?.closest(OPEN)) /** @type {HTMLElement} */ (writing).blur();
      for (let n = 0; n < 10 && open(); n++) await new Promise((done) => win.setTimeout(done, 50));
    }
    return !open() && !locked(editor) && mark() === page && editor.focusBlock(id) && editor.selected[0] === id;
  }

  /** The same road as Choose image…, for this block. @param {string} id @param {File} file */
  async function give(id, file) {
    const input = /** @type {HTMLInputElement | null} */ (doc.querySelector(FILE));
    if (!await choose(id) || !input) return say(WORDS.busy);
    // From the button, as if it had been pressed: the empty description is then next (picture-jobs.js).
    /** @type {HTMLElement | null} */ (doc.querySelector(CHOOSE))?.focus({ preventScroll: true });
    const one = new win.DataTransfer();
    one.items.add(file);
    input.files = one.files;
    input.dispatchEvent(new win.Event('change', { bubbles: true }));
  }

  /** @param {string} after @param {File} file */
  async function add(after, file) {
    if (!await choose(after)) return say(WORDS.busy);
    const { section } = editor, layout = editor.frame === 'compact' ? 'compact' : 'wide';
    let id = '';
    try {
      const insertion = instantiateTemplate('image',
        /** @type {any} */ ({ section, doc: {}, schema: { type: 'page', fields: [] } }), { frame: layout });
      if (editor.apply(insertionOps(section, insertion, after), insertion.label)) [id] = insertion.blockIds;
    } catch { /* a page + Block can't add to either */ }
    if (id) await give(id, file);
    else say(WORDS.busy);
  }

  /** Files and addresses from outside; words may still be dropped in a field. @param {DragEvent} event */
  function ours(event) {
    const types = own ? [] : event.dataTransfer?.types ?? [];
    if (types.includes('Files')) return true;
    return types.includes('text/uri-list') && !takesWords(/** @type {Element} */ (event.target));
  }

  doc.addEventListener('dragstart', () => { own = true; });
  for (const type of ['dragend', 'pointerdown']) doc.addEventListener(type, () => { own = false; });
  for (const type of /** @type {const} */ (['dragenter', 'dragover'])) {
    win.addEventListener(type, (event) => {
      if (!ours(event)) return;
      event.preventDefault();
      over = event.target;
      /** @type {DataTransfer} */ (event.dataTransfer).dropEffect = 'copy';
      show(aim(event), event);
    });
  }
  win.addEventListener('dragleave', ({ target }) => { if (target === over) show(null); });
  win.addEventListener('drop', (event) => {
    if (!ours(event)) return;
    event.preventDefault();
    show(null);
    const to = aim(event), [file, more] = /** @type {DataTransfer} */ (event.dataTransfer).files;
    if (to.does === 'no' || !to.id) return say(to.words);
    if (!file || more) return say(more ? WORDS.several : WORDS.link);
    const wrong = kindIssue(file);
    if (wrong) return say(wrong);
    void (to.does === 'replace' ? give : add)(to.id, file);
  });

  doc.addEventListener('paste', (event) => {
    const [file, more] = event.clipboardData?.files ?? [], target = /** @type {Element} */ (event.target);
    // Words copied with a picture are words, and a text that is open takes its own paste.
    if (!file || event.defaultPrevented || event.clipboardData?.types.includes('text/plain')) return;
    if (takesWords(target) && !target.closest(FIELDS)) return;
    event.preventDefault();
    if (more) return say(WORDS.oneOnly);
    if (locked(editor) || !editor.section) return say(WORDS.locked);
    const [id, other] = editor.selected, block = editor.section.blocks.find((one) => one.id === id);
    if (other || !block || !isPicture(block)) return say(WORDS.choose);
    if (block.binding != null) return say(WORDS.bound);
    const wrong = kindIssue(file);
    if (wrong) return say(wrong);
    void give(id, file);
  });
}
