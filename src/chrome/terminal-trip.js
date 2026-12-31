import { endForm } from '../canvas/open-form.js';
import { afterDraft, anchor, pageOf, rememberPlace, returnToPage } from './terminal-place.js';

const OVERLAY = 'dialog[open], [role=dialog], [role=menu], [role=listbox], ui-popover-content, [popover]';
const ENTRY = 'Ctrl+Shift+F8';

/** @param {Element} nav @param {HTMLElement} bar @param {HTMLElement} editor @param {Element | null} aside
 * @param {{ region: HTMLElement, heading: HTMLElement }} preview
 * @param {(surface: 'tui' | 'web') => void} choose @param {() => void} fallback */
export function terminalTrip(nav, bar, editor, aside, { region, heading }, choose, fallback) {
  const doc = editor.ownerDocument;
  const read = () => rememberPlace(editor, aside);
  /** @type {ReturnType<typeof read> | undefined} */ let pressed, from;
  /** @type {ReturnType<typeof anchor> | undefined} */ let moved;
  const radio = bar.querySelector('[aria-controls=tui-preview]');
  radio.setAttribute('aria-keyshortcuts', 'Control+Shift+F8');
  radio.setAttribute('title', 'Terminal (' + ENTRY + ')');
  region.setAttribute('aria-keyshortcuts', 'Escape');
  const canvas = editor.querySelector('[data-slot=agility-canvas]');
  if (canvas) {
    const keys = canvas.getAttribute('aria-description') ?? '';
    canvas.setAttribute('aria-description', (keys + ' ' + ENTRY + ' opens Terminal. Esc comes back.').trim());
  }
  // A pointer takes focus before click, including on the way through More.
  nav.addEventListener('pointerdown', (event) => {
    const at = /** @type {Element} */ (event.target);
    if (region.hidden && (radio.contains(at) || at.closest('#more ui-popover-trigger'))) {
      const place = read();
      if (place.mark || !pressed) pressed = place;
    } else pressed = undefined;
  }, true);
  nav.addEventListener('pointercancel', () => { pressed = undefined; });
  // The canvas and inspector remain writable during a visit. A new focus there supersedes even
  // a selection saved for return. The switch itself can be inside the inspector.
  for (const root of [editor, aside]) root?.addEventListener('focusin', event => {
    const node = /** @type {Element} */ (event.target);
    // Tab out of the frame and back may pass through the layout controls.
    if (bar.contains(node) || region.contains(node)) return;
    if (!node.closest('[data-slot=agility-bar], #more ui-popover-trigger')) clear();
  });

  function begin() {
    from = pressed ?? read();
    pressed = moved = undefined;
  }
  function clear() { pressed = from = moved = undefined; }
  function back() {
    const target = from, step = moved;
    clear();
    if (!returnToPage(editor, aside, target, step)) fallback();
  }
  function describe() {
    const pre = region.querySelector('pre');
    if (!pre) return;
    const hint = region.querySelector('[data-slot=agility-tui-hint]');
    const summary = region.querySelector('[data-slot=agility-tui-focus]');
    if (summary.id) return;
    summary.id = region.id + '-position';
    hint.textContent = 'Up and Down move between blocks. Tab leaves the frame. Esc returns to Web. '
      + ENTRY + ' opens Terminal.';
    // The full instructions remain the frame's accessible description at both sizes.
    const short = doc.createElement('p');
    short.setAttribute('aria-hidden', 'true');
    short.textContent = '↑ ↓ Blocks · Esc to Web';
    hint.after(short);
    const phone = doc.defaultView?.matchMedia?.('(width < 600px)');
    const fit = () => {
      hint.toggleAttribute('hidden', !!phone?.matches);
      short.hidden = !phone?.matches;
    };
    phone?.addEventListener('change', fit);
    fit();
    pre.setAttribute('aria-describedby', summary.id + ' ' + hint.id);
  }
  function focus() {
    const pre = region.querySelector('pre');
    if (!pre || pre.closest('[hidden]')) return heading.focus();
    pre.scrollLeft = 0;
    // The dock is the first thing below the sticky header. Its own scroll follows the pane on focus.
    pre.focus({ preventScroll: true });
    const view = doc.defaultView;
    const show = () => {
      if (doc.activeElement === pre && view?.scrollY) view.scrollTo({ top: 0, behavior: 'instant' });
    };
    show();
    view?.requestAnimationFrame?.(show);
  }

  const composing = new WeakSet();
  /** @param {KeyboardEvent} event */
  function key(event) {
    const at = /** @type {Element} */ (event.target);
    if (event.defaultPrevented || event.repeat || event.isComposing || event.keyCode === 229 ||
      composing.has(at) || event.metaKey || event.altKey) return;
    if (event.key === 'F8' && event.ctrlKey && event.shiftKey) {
      if (region.contains(at) || at.closest(OVERLAY)) return;
      event.preventDefault();
      // Already there, on the switch: keep the place the author left.
      if (!region.hidden && bar.contains(at)) return focus();
      const place = read();
      if (!endForm(editor)) return;
      pressed = place;
      choose('tui');
      focus();
    } else if (!region.hidden && event.key === 'Escape' && !event.ctrlKey && !event.shiftKey &&
      (region.contains(at) || bar.contains(at))) {
      // A child gets first refusal, including a popup whose own Escape listener runs at document level.
      if (at.closest(OVERLAY) || region.querySelector('[aria-expanded=true], dialog[open], [data-state=open]')) return;
      event.preventDefault();
      if (!endForm(editor)) return;
      choose('web');
      back();
    }
  }
  for (const root of [editor, aside, bar, region]) {
    if (!root) continue;
    root.addEventListener('compositionstart', event => composing.add(event.target), true);
    root.addEventListener('compositionend', event => composing.delete(event.target), true);
    root.addEventListener('keydown', key);
  }

  return { begin, clear, back, focus, describe,
    move(/** @type {string} */ id) {
      // After editing elsewhere an explicit step in the frame starts a fresh visit.
      from ??= read();
      moved = anchor(editor, id);
    },
    /** Keep the request through saves. A block may still be on its way into the saved page. */
    selection() {
      if (from && from.page !== pageOf(editor)) {
        clear();
        return { selectedBlockId: '' };
      }
      const target = moved ?? afterDraft(editor, from);
      return { selectedBlockId: target?.id, previousIds: target?.before,
        selectedItem: moved ? undefined : from?.mark?.row };
    },
  };
}
