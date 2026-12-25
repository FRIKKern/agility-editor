import { resolvePlaces } from '../canvas/grid.js';
import { landingSaid } from '../canvas/landed-said.js';
import { afterPress, holdFields } from '../canvas/open-form.js';
import { blockName } from '../model/block-name.js';
import { stepName } from '../model/block-said.js';
import { applyOp } from '../ops/place.js';
import { closeGestureRows } from '../ops/close-rows.js';
import { holdNumbers, keepsWords, laterMoves, overTheirs, publishNumbers } from './block-inspector-keyboard.js';
import { createChromeButton } from './button.js';
import { fieldsSaid } from './fields-said.js';
import { numbersGone, numbersNotice } from './inspector-notice.js';
import { createPlaceInspector } from './place-inspector.js';

/** @typedef {import('./standalone-shell.js').ShellEditor} ShellEditor */
/** @typedef {import('../ops/place.js').PinFrameOp} PinFrameOp */
/** @typedef {import('../ops/place.js').PlaceOp} PlaceOp */

const REFUSED = 'The editor refused the change.';
let nextRegion = 0;

/**
 * Mounts Row, Column and their spans at the end of the block's panel, behind Layout (closed, so the sheet keeps its
 * height until an author opens it), so a block moves and resizes by typing as well as by a drag (WCAG 2.5.7). They
 * change the frame being edited, Wide or Compact, as a drag does: the place and the rows it leaves empty closed go
 * through the editor's apply as one undo step. A value out of range applies nothing. Numbers that are typed go in when
 * the author turns to something else, as in the block's own fields, and what can't be is named. They stay when
 * somebody else moves the block, and the bar says so when they then replace that change. When the author moves it, or
 * resets the frame, they go, and are named (place-later.js, docs/TEXT-OWNER.md). Pin frame and Reset pin and unpin
 * that frame, one undo step each. Any other op is dropped. Returns its sync, for a loaded or saved draft.
 * @param {Document} doc @param {ShellEditor} editor @param {Element} panel the block inspector's panel
 * @param {() => boolean} readOnly
 * @param {typeof createPlaceInspector} [create] builds the fields; a test hands one that keeps their onOp
 * @param {() => { rev: string } | undefined} [getDraft] the saved page, on Agility's own page only
 */
export function mountPlaceFields(doc, editor, panel, readOnly, create = createPlaceInspector, getDraft = undefined) {
  const told = fieldsSaid(editor), held = {};
  const place = create(doc, { area: true, onOp(op) {
    if (!editor.section || readOnly()) return;
    if (op.op === 'pin-frame') pinFrame(op);
    else if (op.op === 'place') put(op);
  } });
  const reset = laterMoves(editor, told, place), putOver = overTheirs(editor, told);
  /** Puts a block in its new place, as one step. @param {PlaceOp} op
   * @param {number[]} [over] the numbers in it that somebody else changed
   * @param {ReturnType<typeof place.pending>} [typed] what the bar names if an app says no after a while: the fields
   * don't have it any more then @returns {boolean} whether it was taken */
  function put(op, over = place.over(), typed = place.pending()) {
    const section = editor.section;
    if (!section || readOnly()) return false;
    const block = section.blocks.find(({ id }) => id === op.id);
    const [r0, c0, r1, c1] = resolvePlaces(section, op.frame)[op.id]?.area ?? [];
    const [n0, m0, n1, m1] = op.area ?? [];
    const moved = n0 !== r0 || m0 !== c0, resized = n1 - n0 !== r1 - r0 || m1 - m0 !== c1 - c0;
    const verb = resized ? (moved ? 'Moved and resized' : 'Resized') : 'Moved';
    const ops = closeGestureRows(section, [op]);
    say('');
    const step = `${verb} ${stepName(block, undefined, editor.fields)}`;
    const what = `numbers ${op.id}: ${typed?.numbers}`;
    // Asked for again: what was said of the last no is over.
    told.back(what);
    const no = () => typed && told.gone(numbersNotice(blockName(typed.block), typed.numbers, REFUSED), what);
    if (!putOver(op, over, () => editor.apply(/** @type {any} */ (ops), step), no)) return false;
    // The author has gone on: the fields are another block's.
    if (editor.selected.join() !== op.id) return true;
    // The rows the block left empty closed, so it may not be where the fields asked: the fields show where it is,
    // and the note says why, briefly, as the sheet has little room at 200 % text on a phone.
    sync();
    place.discard();
    try {
      const landed = editor.section, open = applyOp(section, op).section;
      say(landed ? landingSaid(landed, op.frame, op.id, open, section, true) : '');
    } catch { say(''); }
    // At 200 % text the sheet shows little more than Row: the words come in under it, once the canvas has drawn the
    // closed rows and the sheet has settled to the page's new height.
    const show = () => said.textContent && said.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
    const win = doc.defaultView;
    win?.requestAnimationFrame?.(() => win.requestAnimationFrame(show));
    return true;
  }
  // Said under the Row box, in its field, where focus stays after Enter: the sheet keeps a focused field whole.
  const said = doc.createElement('p');
  said.dataset.slot = 'agility-place-said';
  said.setAttribute('role', 'status');
  said.style.margin = '0.5rem 0 0';
  const say = (/** @type {string} */ words) => { if (said.textContent !== words) said.textContent = words; };
  // A disclosure. Its button sits in the Apply row, before Delete block, which stands
  // last and by itself. Its fields end the panel: the row, pinned at the sheet's foot, never sits over them, and Row
  // is the next stop after it.
  const region = doc.createElement('div');
  region.id = `agility-place-fields-${++nextRegion}`;
  region.dataset.slot = 'agility-place-disclosure';
  region.style.flexBasis = '100%';
  place.panel.removeAttribute('aria-label');
  region.append(place.panel);
  place.panel.querySelector('input[name=row]')?.closest('[data-slot=field]')?.append(said);
  const open = (/** @type {boolean} */ expanded) => {
    region.hidden = !expanded || toggle.host.hidden;
    toggle.slot.setAttribute('aria-expanded', String(expanded));
  };
  const toggle = createChromeButton(doc, 'Layout', () => open(region.hidden));
  toggle.host.dataset.slot = 'agility-place-toggle';
  toggle.setDisabled(false);
  toggle.slot.setAttribute('aria-controls', region.id);
  open(false);
  const row = panel.querySelector(':scope > [data-slot=agility-block-actions]');
  const remove = /** @type {HTMLElement | null | undefined} */ (row?.querySelector('[aria-label="Delete block"]'));
  if (remove) remove.before(toggle.host);
  // The hosts have no box of their own: the slots hold the room between the two, and Delete block at the row's end.
  toggle.slot.style.marginInlineEnd = '1rem';
  const end = /** @type {HTMLElement | null | undefined} */ (remove?.querySelector('[data-slot=button]'));
  if (end) end.style.marginInlineStart = 'auto';
  else (row ?? panel).append(toggle.host);
  panel.append(region);
  /** The pressed button hides and the other takes its place, so focus goes there. @param {PinFrameOp} op */
  function pinFrame(op) {
    const size = `${op.frame[0].toUpperCase()}${op.frame.slice(1)}`;
    say('');
    const step = () => editor.apply(/** @type {any} */ ([op]), `${op.pin ? 'Pinned' : 'Reset'} the ${size} layout`);
    if (!(op.pin ? step() : reset(step))) return;
    sync();
    const other = [...region.querySelectorAll('[data-slot=agility-place-pin], [data-slot=agility-place-reset]')]
      .find((host) => !(/** @type {HTMLElement} */ (host).hidden));
    /** @type {HTMLElement | null | undefined} */ (other?.querySelector('[data-slot=button]'))?.focus();
  }
  /** Puts the numbers in the page, as Apply layout does. @returns what couldn't be, and why */
  function finish() {
    told.back(held);
    if (place.pending()?.why === '') place.submit();
    const left = place.pending();
    return left && { ...left, why: left.why || REFUSED };
  }
  /** The author has turned to something else. A block that is pressed stays under the press: the numbers go in when it
   * is over, and only if nothing has moved their block since. They never touch a page that took the old one's place. */
  function leave() {
    told.back(held);
    const typed = place.pending();
    if (!typed) return;
    const { block, numbers, why } = typed, name = blockName(block);
    if (!editor.section?.blocks.some(({ id }) => id === block.id))
      return told.gone(numbersGone(`“${name}” was deleted`, numbers));
    const over = place.over(), op = why ? null : place.plan();
    if (!op) return told.gone(numbersNotice(name, numbers, why || REFUSED));
    const area = () => String(editor.section && resolvePlaces(editor.section, op.frame)[op.id]?.area);
    const page = told.page(), was = area();
    const go = () => {
      if (told.page() !== page) return;
      if (area() !== was) told.gone(numbersGone(`The layout of “${name}” changed`, numbers));
      else if (!put(op, over, typed)) told.gone(numbersNotice(name, numbers, REFUSED));
    };
    const canvas = editor.querySelector('[data-slot="agility-canvas"]');
    if (!canvas || !afterPress(canvas, go, 'words')) go();
  }
  holdFields(editor, (side, step) => {
    const left = readOnly() ? null : finish();
    if (!left) return step();
    told.waits(side, { label: left.names, name: blockName(left.block), reason: left.why, composing: false });
    return false;
  });
  publishNumbers(editor, getDraft, place, finish, (words) => told.gone(words, held));
  let shown = '', era = told.page();
  /** Numbers that are typed belong to their block in the view they were typed in: they stay there whoever moves it, and
   * when either is left they go in, or are named. Nothing typed for a page that is replaced may touch the new one. */
  const sync = () => {
    const [id, other] = editor.selected, now = `${id} ${other} ${editor.frame}`, replaced = era !== told.page();
    if (replaced) {
      era = told.page();
      place.discard();
    }
    const find = (/** @type {string | undefined} */ which) =>
      editor.section?.blocks.find((block) => block.id === which) ?? null;
    const typed = place.pending();
    // Another block, or none, or another view: what Apply said was of the one before.
    if (now !== shown || (typed && !find(typed.block.id))) {
      shown = now;
      leave();
      say('');
    }
    place.sync({ section: editor.section, frame: editor.frame ?? '', block: other ? null : find(id),
      readOnly: readOnly() }, !replaced);
    if (!place.pending()) told.back(held);
    toggle.host.hidden = place.panel.hidden;
    open(toggle.slot.getAttribute('aria-expanded') === 'true');
  };
  // Escape discards the numbers typed here, before the panel moves focus. The block's words it puts in. Where
  // Layout is closed the author doesn't see them: they stay, and the bar says so (panel-line-said.js).
  panel.addEventListener('keydown', (event) => {
    const key = /** @type {KeyboardEvent} */ (event);
    if (key.key === 'Escape' && !key.isComposing && key.keyCode !== 229
      && (!region.hidden || region.contains(/** @type {Element} */ (key.target)))
      && !keepsWords(/** @type {Element} */ (key.target))) {
      const typed = place.pending();
      place.discard();
      told.back(held);
      // Under the page Layout closes with it, so the author doesn't see them go.
      if (typed && region.closest('[data-line]')) told.gone(numbersGone('You pressed Esc', typed.numbers));
    }
  }, true);
  const putIn = () => { if (!readOnly()) finish(); };
  holdNumbers(panel, {
    press() {
      const canvas = editor.querySelector('[data-slot="agility-canvas"]');
      if (canvas && place.pending()) afterPress(canvas, putIn, 'words');
    },
    close() { putIn(); open(false); },
  });
  told.follow(region);
  region.addEventListener('input', () => told.back(held));
  editor.addEventListener('bp-agility:select', sync);
  editor.addEventListener('bp-agility:ops', sync);
  const Observer = doc.defaultView?.MutationObserver;
  const attributeFilter = ['frame', 'readonly', 'draft-saving'];
  if (Observer) new Observer(sync).observe(editor, { attributes: true, attributeFilter });
  sync();
  return sync;
}
