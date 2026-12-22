// Italic and links typed in a paragraph where it stands (decision 0011), beside text-edit.js's plain box and with the
// same keys: Enter splits or goes on, Escape saves, Backspace takes an empty paragraph away. The shared editor owns
// the typing and its own undo while the box is open. Leaving it is one step in the page's history.
import { cleanRuns } from '../model/editor-runs.js';
import { deepActiveElement } from './canvas-focus.js';
import { openChanges } from './open-changes.js';
import { caretAfter, caretPlace, openPaper, paperKey, placeCaret, readPaper, surfaceOf,
  takeNote } from './paper-editor.js';
import { textHost } from './text-host.js';

/** @typedef {import('../model/paragraph-runs.js').Run} Run */
/**
 * @typedef {{ runs: Run[], continuation?: boolean, empty?: 'commit' | 'backspace', resume?: () => void,
 *   starter?: boolean, at?: number, undo?: () => boolean, label: string, say: (text: string) => string,
 *   current: () => HTMLElement | null, hint: (box: HTMLElement, text?: string) => void,
 *   commit: (value: Run[] | '', advance?: boolean, more?: Run[][], caret?: number) => string | Promise<string>,
 *   wait: (run: () => void) => boolean, link?: (ask: LinkAsk) => OpenLink | null }} RichEdit
 * As text-edit.js's TextEdit. `at` is the character the caret starts on, the end when unset. `more` holds the
 * paragraphs after the first, and `caret` counts to the one Enter leaves the caret in.
 */

/** What the link field needs, and what the box keeps of it while it is open.
 * @typedef {{ box: HTMLElement, range: Range, href: string, save: (href: string) => boolean, remove: () => void,
 *   typed: (differs: boolean) => void, closed: (how: 'saved' | 'cancelled' | 'left') => void }} LinkAsk
 * @typedef {{ contains: (node: Node | null) => boolean, close: () => void }} OpenLink */

const STOPPED = ['bp-canvas-ops', 'bp-canvas-history', 'bp-selection-change', 'bp-canvas-link-request'];

/** Mounts the shared editor in `node`'s paragraph. False, with nothing changed, when it cannot hold the words.
 * @param {HTMLElement} node @param {RichEdit} edit @param {Run[][]} [draft] words from a refused save */
export function editRich(node, edit, draft) {
  const { label, say, commit, wait } = edit;
  const doc = node.ownerDocument, name = `${label} text`;
  const host = edit.continuation ? doc.createElement('p') : textHost(node);
  if (!host) return false;
  const shown = [...host.childNodes];
  if (edit.continuation) {
    host.style.marginBlock = 'var(--agility-gap-m) 0';
    node.append(host);
  }
  const hint = doc.createElement('span'), box = openPaper(host, draft ?? [edit.runs]);
  const surface = box && surfaceOf(box);
  if (!box || !surface) {
    if (edit.continuation) host.remove();
    return false;
  }
  box.dataset.slot = 'agility-text';
  surface.dir = 'auto';
  surface.spellcheck = true;
  surface.setAttribute('role', 'textbox');
  surface.setAttribute('aria-multiline', 'true');
  surface.setAttribute('aria-label', name);
  surface.setAttribute('aria-keyshortcuts', 'Enter Shift+Enter Meta+Enter Control+Enter Escape Meta+I Control+I');
  const apple = /mac|iphone|ipad/i.test(doc.defaultView?.navigator?.platform ?? '');
  let open = true, saving = false, words = draft ?? [edit.runs];
  /** The paragraph a pending Enter splits, counted from one. */ let splitting = 0;
  // A render can take the box away before its words are saved, and the editor empties itself when that happens.
  const read = () => box.isConnected ? words = readPaper(box) : words;
  const blank = () => !surface.textContent?.trim();
  const focused = () => box.contains(deepActiveElement(box)) || !!link?.contains(deepActiveElement(box));
  const close = (/** @type {boolean} */ refocus) => {
    const back = refocus && focused();
    open = false;
    tell(false);
    if (edit.continuation) host.remove();
    else host.replaceChildren(...shown);
    if (back && node.isConnected) node.focus({ preventScroll: true });
  };
  // An empty paragraph shows its name until it has words, as the plain box does.
  hint.textContent = shown.map((part) => part.textContent).join('');
  hint.setAttribute('aria-hidden', 'true');
  hint.style.cssText = 'position:absolute;color:var(--ui-muted-foreground)';
  const showHint = () => { if (blank()) host.prepend(hint); else hint.remove(); };
  /** @type {OpenLink | null} */ let link = null;
  /** Focus is on its way into the link field. */ let linking = false;
  // The panel's Link button follows this: whether there is anything to link, and the link the caret is in.
  const tell = (/** @type {boolean} */ on) => {
    const { selection, link: at } = on ? box.state() : { selection: { empty: true }, link: null };
    box.dispatchEvent(new (doc.defaultView?.CustomEvent ?? CustomEvent)('agility-link-state', { bubbles: true,
      detail: { words: !selection.empty, href: at?.href ?? '', open: openLink } }));
  };
  const openLink = () => {
    const { selection, link: at } = box.state(), here = doc.getSelection();
    if (link || saving || !open || !here?.rangeCount) return;
    if (selection.empty && !at) { edit.hint(surface, 'Select the words to link first.'); return; }
    const range = here.getRangeAt(0).cloneRange(), from = range.startContainer;
    const whole = selection.empty && (from.nodeType === 1 ? /** @type {Element} */ (from) : from.parentElement)
      ?.closest('a');
    if (whole) range.selectNodeContents(whole);
    linking = true;
    link = edit.link?.({
      box, range, href: at?.href ?? '',
      save: (href) => box.toggleMark('link', { href }),
      remove: () => { box.toggleMark('link'); },
      typed: address,
      closed(how) {
        link = null;
        address(false);
        if (how === 'left') { left(); return; }
        box.focusSelection();
        // The next keystroke goes after the linked words. After a cancel they are selected as they were.
        if (how === 'saved') caretAfter(box);
      },
    }) ?? null;
    linking = false;
  };
  const cancelDraft = () => { close(true); edit.resume?.(); };
  /** @param {boolean} refocus @param {number} [split] how many paragraphs stay before the caret's */
  const finish = async (refocus, advance = false, split = 0) => {
    if (!open || saving) return;
    const all = read(), rows = all.map(cleanRuns), kept = rows.filter((runs) => runs.length);
    const [value = '', ...more] = kept, caret = split && rows.slice(0, split).filter((runs) => runs.length).length;
    // As the plain box: a repaint's own blur never deletes a paragraph.
    const remove = !value && edit.empty && (advance || (!refocus && box.isConnected && edit.empty === 'commit'));
    open = false;
    let why = value || remove ? commit(value, advance, more, caret) : '';
    if (typeof why !== 'string') {
      saving = true;
      why = await why;
      saving = false;
    }
    if (!why) { close(refocus && !advance); return; }
    open = box.isConnected;
    const said = `${label} not saved: ${why}`;
    const again = open ? null : edit.current();
    if (open || (again && editRich(again, edit, all))) {
      if (open) surface.title = said;
      say(`${said}. The words stay in the box. Press ${!value && edit.empty ? 'Backspace' : 'Esc'} to retry.`);
      return;
    }
    say(`${said}. Dropped: ${kept.map((runs) => runs.map((run) => run.text).join('')).join('\n')}`);
    close(refocus && !advance);
  };
  const refuseEmpty = () => {
    surface.title = `${label} cannot be empty`;
    surface.setAttribute('aria-invalid', 'true');
    surface.setAttribute('aria-errormessage', say(`${surface.title}: type words, or Esc to cancel.`));
  };
  const enter = (/** @type {KeyboardEvent} */ ev) => {
    const stop = () => { ev.preventDefault(); ev.stopPropagation(); };
    if (ev.repeat) { stop(); return; }
    if (ev.shiftKey || ev.altKey) return;
    const plain = !ev.metaKey && !ev.ctrlKey;
    if (blank()) {
      stop();
      if (plain && edit.empty === 'commit') finish(true, true);
      else if (edit.continuation && !plain) cancelDraft();
      else refuseEmpty();
      return;
    }
    if (!plain) { stop(); finish(true); return; }
    const place = caretPlace(box);
    if (!place?.before.trim()) { stop(); return; }
    if (place.after.trim()) splitting = place.index + 1;
    else if (place.collapsed && place.index === place.count - 1) { stop(); finish(true, true); }
  };
  // The editor's own listener is on its surface, inside the box: capture comes before it.
  box.addEventListener('keydown', (ev) => {
    splitting = 0;
    if (saving) { ev.preventDefault(); ev.stopPropagation(); return; }
    if (ev.isComposing || ev.keyCode === 229 || !open) return;
    const stop = () => { ev.preventDefault(); ev.stopPropagation(); };
    const mod = (ev.metaKey || ev.ctrlKey) && !ev.altKey, key = ev.key.toLowerCase();
    if (mod && (key === 'z' || (key === 'y' && !ev.shiftKey))) {
      stop();
      const back = key === 'z' && !ev.shiftKey, side = back ? 'undo' : 'redo';
      if (box.can(side)) box[side]();
      // A fresh box has nothing of its own to undo, so the page's last step goes back.
      else if (back && !draft && !box.can('redo') && !ev.repeat) edit.undo?.();
    } else if (mod && key === 'k' && !ev.shiftKey) {
      stop();
      if (!ev.repeat) openLink();
    } else if (ev.key === 'Escape') {
      stop();
      finish(true);
    } else if (ev.key === 'Enter') enter(ev);
    else if (ev.key === 'Backspace' && !mod && !ev.altKey && !ev.shiftKey && !ev.repeat && blank()
      && (edit.continuation || edit.empty)) {
      stop();
      if (edit.continuation) cancelDraft();
      else finish(true, true);
    } else {
      const may = paperKey(ev, apple);
      if (may !== 'pass') ev.stopPropagation();
      if (may === 'block') ev.preventDefault();
    }
  }, true);
  // By now the editor has split the paragraph itself, so both halves keep their italic and links.
  box.addEventListener('keydown', (ev) => {
    if (splitting && ev.defaultPrevented) finish(true, true, splitting);
    splitting = 0;
  });
  for (const type of ['beforeinput', 'paste', 'cut', 'drop']) {
    box.addEventListener(type, (ev) => { if (saving) { ev.preventDefault(); ev.stopPropagation(); } }, true);
  }
  for (const type of ['paste', 'drop']) box.addEventListener(type, () => {
    const said = takeNote(box);
    if (said) edit.hint(surface, said);
  });
  for (const type of STOPPED) box.addEventListener(type, (ev) => ev.stopPropagation());
  box.addEventListener('input', () => {
    for (const attribute of ['aria-invalid', 'aria-errormessage', 'title']) surface.removeAttribute(attribute);
    showHint();
  });
  // Paste, italic, a split and undo change the words with no input event of the browser's own. Whoever follows open,
  // unsaved words hears one for each step.
  const changed = () => box.dispatchEvent(new (doc.defaultView?.Event ?? Event)('input', { bubbles: true }));
  box.addEventListener('bp-canvas-history', changed);
  const address = openChanges(box, edit.runs, read);
  if (draft) changed();
  showHint();
  // As the plain box: commit after the render or press that took focus, and keep the box when the window is left.
  const held = () => { if (!focused()) finish(false); };
  const left = () => {
    if (!open) return;
    read();
    queueMicrotask(() => {
      if (!open || (box.isConnected && doc.hasFocus?.() === false)) return;
      if (!wait(held)) finish(false);
    });
  };
  box.addEventListener('blur', () => { if (link) link.close(); else left(); });
  box.addEventListener('focusout', (ev) => {
    const to = /** @type {Node | null} */ (/** @type {FocusEvent} */ (ev).relatedTarget);
    if (!box.contains(to) && !link?.contains(to) && !linking) left();
  });
  box.addEventListener('bp-selection-change', () => { if (open && !link) tell(true); });
  if (!draft || deepActiveElement(node) === node) {
    box.focusSelection();
    const end = Infinity;
    placeCaret(box, edit.starter && !draft ? 0 : draft ? end : edit.at ?? end, edit.starter ? end : undefined);
    edit.hint(surface);
    if (edit.at === 0 || edit.continuation || edit.undo) {
      surface.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    }
  }
  return true;
}
