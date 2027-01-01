// Bold, italic and links in an open paragraph: the keys, what a screen reader hears, and what the small line by the
// selected words works with (format-line.js). Plain words stand in a textarea until the first mark turns it into the
// box that has them (formatted-box.js).
import { formatRuns, linkAt, slice } from '../ops/paragraph-edit.js';
import { deepActiveElement } from './canvas-focus.js';
import { formatLine } from './format-line.js';
import { drawnIn } from './format-place.js';
import { formatted } from './formatted-box.js';
import { formattedInput, putPasted } from './formatted-input.js';

/** @typedef {import('./format-line.js').Formats} Formats */
/** @typedef {Parameters<Parameters<Formats['onChange']>[0]>[0]} Why */
/** @typedef {import('./text-edit-types.js').TextEdit} TextEdit */
/** @typedef {import('./written-steps.js').Steps} Steps */
/** @typedef {import('../model/paragraph-runs.js').Run} Run */
/** @typedef {{ formats: Formats, toggle: (kind: 'bold' | 'italic') => void, close: () => void,
 *   open: (box: HTMLTextAreaElement, turn: () => HTMLTextAreaElement | null, steps: Steps) => void,
 *   paste: (data: Pick<DataTransfer, 'getData'> & { files?: FileList } | null) => boolean,
 *   renew: (words: string, runs: Run[] | undefined, from: number, to: number) => void }} Marks
 * `paste`: whether plain words took in what is pasted, with its marks. `renew`: others' words come in the place of
 * these, and can have marks */

const LINE = '[data-slot="agility-format-line"]', SELECT = 'Select the words to link first.';
const inLine = (/** @type {any} */ node) => !!node?.closest?.(LINE);
const isApple = (/** @type {Document} */ doc) => /mac|iphone|ipad/i.test(doc.defaultView?.navigator?.platform ?? '');

/** The author goes from `box` to the line, by `ev`, and is still in the text. `left` is called once they leave the line
 * for anything else. @param {HTMLElement} box @param {FocusEvent} ev @param {() => void} left
 * @returns {boolean} whether that is so */
export function toLine(box, ev, left) {
  if (!inLine(ev.relatedTarget)) return false;
  const doc = box.ownerDocument, line = /** @type {Element} */ (ev.relatedTarget).closest(LINE);
  const gone = (/** @type {any} */ { type, target, relatedTarget }) => {
    const to = type === 'focusin' ? target : relatedTarget;
    if (inLine(to)) return;
    const over = () => {
      doc.removeEventListener('focusin', gone);
      line?.removeEventListener('focusout', gone);
      if (to !== box && deepActiveElement(box) !== box) left();
    };
    // To nowhere: the window was left, or the line was moved in the page and gets the focus back at once.
    if (to) over(); else queueMicrotask(() => { if (!fromLine(box) && doc.hasFocus?.() !== false) over(); });
  };
  doc.addEventListener('focusin', gone);
  line?.addEventListener('focusout', gone);
  return true;
}
/** @param {HTMLElement} box */
export const fromLine = (box) => inLine(deepActiveElement(box));

/** From when a paragraph's text opens until it closes, whichever box it stands in. @param {TextEdit} edit
 * @param {Document} doc @returns {Marks} */
export function marksFor(edit, doc) {
  /** @type {HTMLTextAreaElement} */ let box;
  /** @type {() => HTMLTextAreaElement | null} */ let turn;
  /** @type {Steps} */ let steps;
  /** @type {() => void} */ let stop = () => {};
  /** The small line, once there are words to show it by. @type {(() => void) | undefined} */ let line;
  /** Where the mouse was let go just now. @type {number | undefined} */ let released;
  /** @type {Set<(why: Why) => void>} */ const heard = new Set();
  const tell = (/** @type {Why} */ why) => {
    if (!line && /^(select|mark|ask-link)$/.test(why) && box.selectionStart !== box.selectionEnd) {
      line = formatLine(formats);
    }
    for (const fn of [...heard]) fn(why);
  };
  const range = () => /** @type {[number, number]} */ ([box.selectionStart, box.selectionEnd]);

  /** Why no mark can be put on now, or ''. */
  function wrong() {
    if (box.readOnly) return 'This page can’t be edited now.';
    if ('asks' in box.dataset) return 'Wait for the save to finish first.';
    if (formatted(box) ? formatted(box)?.composing : box.hasAttribute('data-composing')) {
      return 'Finish the letter you are writing first.';
    }
    return formatted(box) ? '' : edit.plain?.() ?? '';
  }
  /** The text with marks, which a textarea becomes. */
  const words = () => formatted(formatted(box) ? box : turn());

  /** @param {'bold' | 'italic'} kind */
  function toggle(kind) {
    const why = wrong(), now = why ? undefined : words(), name = kind === 'bold' ? 'Bold' : 'Italic';
    if (!now) { edit.tell?.(why); return; }
    const [from, to] = range();
    let on = false;
    if (from === to) {
      const marks = { ...now.typing() };
      on = !marks[kind];
      now.next = { ...marks, [kind]: !on ? undefined : kind === 'bold' ? 'bold' : true };
    } else {
      const runs = formatRuns(now.runs, from, to, kind, '', (is) => { on = !!is; });
      now.steps.before(from, to);
      now.put(runs, from, to, { type: `format${name}` });
    }
    edit.tell?.(`${name} ${on ? 'on' : 'off'}`);
    tell('mark');
  }

  /** What is selected, as it is drawn. */
  function drawn() {
    const [from, to] = range();
    return from === to ? null : formatted(box)?.range(from, to) ?? drawnIn(box, from, to);
  }

  /** @type {Formats} */
  const formats = {
    doc, box: () => box, range, toggle,
    rect: () => drawn()?.getBoundingClientRect?.() ?? null,
    lines: () => [...drawn()?.getClientRects?.() ?? []],
    released: () => released,
    state() {
      const now = formatted(box), [from, to] = range();
      if (!now) return { bold: false, italic: false, href: '', mixedLink: false };
      if (from === to) {
        const { bold, italic } = now.typing(), link = linkAt(now.runs, from);
        return { bold: !!bold, italic: !!italic, mixedLink: false,
          href: (link && slice(now.runs, link[0], link[1])[0].href) ?? '' };
      }
      const part = slice(now.runs, from, to), href = part[0]?.href ?? '';
      const mixedLink = part.some((run) => (run.href ?? '') !== href);
      return { bold: part.every(({ bold }) => bold), italic: part.every(({ italic }) => italic),
        href: mixedLink ? '' : href, mixedLink };
    },
    link(href) {
      const why = wrong();
      if (why) return why;
      const old = formatted(box), selected = range(), caret = selected[0] === selected[1];
      const [from, to] = (caret && old && linkAt(old.runs, selected[0])) || selected;
      if (from === to) return SELECT;
      if (!old && !href) return '';
      /** @type {boolean | null} */ let on = null;
      const say = (/** @type {boolean | null} */ is) => { on = is; };
      // Refused before the box is turned into another.
      try { formatRuns(old?.runs ?? [{ text: box.value }], from, to, 'link', href, say); } catch (error) {
        return /** @type {Error} */ (error).message;
      }
      const now = on === null ? undefined : words();
      if (!now) return '';
      now.steps.before(...selected);
      now.put(formatRuns(now.runs, from, to, 'link', href), ...selected, { type: 'insertLink', data: href });
      edit.tell?.(on ? 'Link added' : 'Link removed');
      tell('mark');
      return '';
    },
    focus() {
      const [from, to] = range();
      box.focus({ preventScroll: true });
      box.setSelectionRange(from, to);
    },
    onChange(fn) {
      heard.add(fn);
      return () => { heard.delete(fn); };
    },
  };

  /** @param {KeyboardEvent} ev */
  function key(ev) {
    if (ev.defaultPrevented || ev.isComposing || ev.keyCode === 229 || ev.altKey || ev.shiftKey) return;
    // On a Mac, Ctrl and a letter are its own ways to move about in a text.
    if (!ev.metaKey && !(ev.ctrlKey && !isApple(doc))) return;
    const letter = ev.key.toLowerCase();
    if (!/^[bik]$/.test(letter)) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.repeat) return;
    if (letter !== 'k') { toggle(letter === 'b' ? 'bold' : 'italic'); return; }
    const [from, to] = range(), now = formatted(box), link = from === to && now ? linkAt(now.runs, from) : null;
    if (link) box.setSelectionRange(...link);
    else if (from === to) { edit.tell?.(SELECT); return; }
    tell('ask-link');
  }
  /** Marks that are pasted in plain words come along. @type {Marks['paste']} */
  function paste(data) {
    const html = data?.getData('text/html');
    if (!data || !html || wrong()) return false;
    if (!/<(a|b|i|em|strong)\b|font-(weight|style)/i.test(html)) return false;
    const now = words(), [from, to] = range();
    return !!now && putPasted(now, data, doc, from, to);
  }

  return {
    formats, toggle, paste,
    /** The text stands in `next` now, which `make` turns into the other kind. */
    open(next, make, taken) {
      stop();
      const now = formatted(next);
      [box, turn, steps] = [next, make, taken];
      if (now) formattedInput(next, now, toggle);
      let dragging = false, last = range().join();
      const moved = () => {
        now?.moved();
        const place = range().join();
        if (dragging || place === last) return;
        last = place;
        tell('select');
      };
      const typed = () => {
        last = range().join();
        tell('type');
      };
      const down = () => { dragging = true; };
      const up = (/** @type {PointerEvent} */ { clientY }) => {
        if (!dragging) return;
        dragging = false;
        setTimeout(() => {
          released = clientY;
          moved();
          released = undefined;
        });
      };
      const pasted = (/** @type {ClipboardEvent} */ ev) => {
        if (!ev.defaultPrevented && paste(ev.clipboardData)) ev.preventDefault();
      };
      const quietly = () => { last = range().join(); };
      /** @type {[EventTarget, string, (ev: any) => void][]} */
      const all = [[doc, 'selectionchange', moved], [doc, 'pointerup', up], [doc, 'pointercancel', up],
        [next, 'pointerdown', down], [next, 'keyup', moved], [next, 'keydown', key], [next, 'paste', pasted],
        [next, 'input', ({ inputType = '' }) => {
          if (!/^(format|insertLink|history)/.test(inputType)) { typed(); return; }
          quietly();
          // Undo and Redo select again what they change.
          if (inputType.startsWith('history')) tell('select');
        }]];
      for (const [on, type, run] of all) on.addEventListener?.(type, run);
      stop = () => { for (const [on, type, run] of all) on.removeEventListener?.(type, run); };
      // What a text opens on isn't the author's choice: a template's words are all selected.
      queueMicrotask(quietly);
    },
    renew(words, runs, from, to) {
      const was = box, now = formatted(box);
      // Once the page is drawn, and after the turn to the other kind below.
      queueMicrotask(() => queueMicrotask(() => tell('renew')));
      if (now) { now.renew(runs ?? [{ text: words }], from, to); return; }
      box.value = words;
      box.setSelectionRange(from, to);
      steps.renew({ runs: [{ text: words }], from, to });
      // The page is being drawn round this box. It becomes the other kind right after that.
      if (runs) queueMicrotask(() => { if (box === was && turn()) formatted(box)?.renew(runs, ...range()); });
    },
    close() {
      stop();
      tell('close');
      heard.clear();
      line?.();
    },
  };
}
