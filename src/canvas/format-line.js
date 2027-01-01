import { completeAddress } from '../core/web-address.js';
import { chosenWords } from './chosen-words.js';
import { beside, selectedLine } from './format-place.js';
import { linkSign } from './link-sign.js';

/** @typedef {{ doc: Document, box(): HTMLElement, rect(): DOMRect | null, range(): [number, number],
 * state(): { bold: boolean, italic: boolean, href: string, mixedLink: boolean },
 * lines?(): DOMRect[], released?(): number | undefined,
 * toggle(kind: 'bold' | 'italic'): void, link(href: string): string, focus(): void,
 * onChange(fn: (why: 'select' | 'type' | 'mark' | 'ask-link' | 'renew' | 'close') => void): () => void }} Formats
 * `renew`: others' words have come in, and the chosen ones can stand elsewhere */

const CHOSEN = 'var(--bark-highlight, var(--ui-muted))';
const PANEL = 'box-sizing:border-box;background:var(--ui-background);color:var(--ui-foreground);'
  + 'border:1px solid var(--ui-border);border-radius:calc(2 * var(--ui-spacing));';
const ROW = PANEL + 'display:flex;align-items:center;height:34px;gap:0;padding:0;';
const TWO_ROWS = { flexDirection: 'column', alignItems: 'stretch', height: '67px' };
const PRESS = 'display:grid;place-items:center;height:32px;min-height:32px;min-width:24px;'
  + 'box-sizing:border-box;padding:0;border:0;background:none;color:inherit;cursor:pointer;'
  + 'border-radius:calc(1.5 * var(--ui-spacing));clip-path:none;outline-offset:-3px;font-size:1rem;';

/** @param {Formats} formats */
export function formatLine(formats) {
  const { doc } = formats, view = doc.defaultView, stop = new view.AbortController();
  const opts = { signal: stop.signal }, capture = { ...opts, capture: true };
  const line = doc.createElement('div'), bar = doc.createElement('ui-toolbar');
  line.dataset.slot = 'agility-format-line';
  line.dir = 'ltr';
  line.hidden = true;
  bar.dataset.slot = 'toolbar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Formatting');
  bar.style.cssText = ROW;

  const row = doc.createElement('div'), field = doc.createElement('ui-input'), input = doc.createElement('input');
  row.style.cssText = ROW;
  field.style.cssText = 'display:contents';
  input.dataset.slot = 'input';
  input.type = 'url';
  input.placeholder = 'Paste or type a link';
  input.setAttribute('aria-label', 'Link address');
  input.style.cssText = 'flex:1;min-width:24px;width:0;height:32px;padding:0 4px;border:0;'
    + 'background:none;color:inherit;outline-offset:-3px;box-sizing:border-box';
  field.append(input);
  const action = doc.createElement('ui-button'), save = doc.createElement('button');
  save.type = 'button';
  save.dataset.slot = 'button';
  save.style.cssText = PRESS + 'padding-inline:4px;font-size:0.8125rem';
  action.append(save);
  row.append(field, action);
  const reason = doc.createElement('div');
  reason.setAttribute('role', 'alert');
  reason.style.cssText = PANEL + 'font:0.875rem/1.4 var(--ui-font-sans);overflow-wrap:anywhere;padding:4px';
  reason.hidden = true;
  line.append(bar, row, reason);

  const chosen = chosenWords(doc);
  let asking = false, removing = false, original = '', active = false, dragging = false, offset = 0, released;
  /** The author has just left the address, and the next Escape leaves the buttons. Else it ends the text, as ever. */
  let left = false;
  const buttons = ['Bold', 'Italic', 'Link'].map((name, i) => {
    const host = doc.createElement('ui-toolbar-button'), button = doc.createElement('button');
    button.dataset.slot = 'toolbar-button';
    button.type = 'button';
    button.tabIndex = i ? -1 : 0;
    button.setAttribute('aria-label', name);
    const key = 'BIK'[i];
    button.setAttribute('aria-keyshortcuts', 'Control+' + key + ' Meta+' + key);
    button.style.cssText = PRESS + 'width:32px';
    if (i === 2) button.append(linkSign(doc));
    else {
      button.textContent = key;
      if (i) button.style.fontStyle = 'italic';
      else button.style.fontWeight = 'bold';
    }
    button.addEventListener('click', () => {
      if (i === 2) return ask();
      formats.toggle(i ? 'italic' : 'bold');
      formats.focus();
      refresh();
    }, opts);
    host.append(button);
    bar.append(host);
    return button;
  });

  function refresh() {
    const { bold, italic, href, mixedLink } = formats.state();
    buttons.forEach((button, i) => {
      const on = [bold, italic, !!href][i];
      button.setAttribute('aria-pressed', i === 2 && mixedLink ? 'mixed' : String(on));
      button.style.background = on ? CHOSEN : 'none';
    });
  }

  function hide() {
    active = asking = false;
    chosen.clear();
    line.hidden = reason.hidden = true;
  }

  function place() {
    if (!active) return;
    chosen.follow(formats.box());
    const box = formats.box(), middle = box.getBoundingClientRect().top + offset;
    let room = beside(box, middle, 34 + reason.offsetHeight);
    // In a narrow margin the address has the whole width, where the buttons stood, and its own button is under it.
    const rows = asking && room?.room < 240 ? beside(box, middle, 67 + reason.offsetHeight, true) : undefined;
    const across = room?.room;
    room = rows ?? room;
    if (!room && !asking) { line.hidden = true; return; }
    const home = room ? box.closest('bp-agility') ?? doc.body
      : box.closest('[data-block-id]') ?? box.parentElement;
    const focused = doc.activeElement === input;
    if (home !== line.parentElement) home.append(line);
    const width = rows ? Math.max(98, Math.min(rows.room, across) - 12)
      : room && asking ? Math.min(240, room.room) : 98;
    line.style.cssText = room
      ? `position:fixed;z-index:2;left:${room.left}px;top:${room.top}px;width:${width}px`
      : 'position:relative;width:min(240px,100%);margin-top:8px;z-index:2';
    row.style.display = asking ? 'flex' : 'none';
    Object.assign(row.style, rows ? TWO_ROWS : { flexDirection: 'row', alignItems: 'center', height: '34px' });
    Object.assign(input.style, rows ? { flex: 'none', width: '100%' } : { flex: '1', width: '0px' });
    action.style.borderTop = rows ? '1px solid var(--ui-border)' : '';
    save.style.width = rows ? '100%' : '';
    bar.style.display = asking ? 'none' : 'flex';
    const entering = line.hidden;
    line.hidden = false;
    if (focused && doc.activeElement !== input) input.focus({ preventScroll: true });
    if (entering && !asking && !view.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
      bar.animate?.([{ opacity: 0 }, { opacity: 1 }], 120);
  }

  function show(release = formats.released?.()) {
    const rect = formats.rect(), [from, to] = formats.range();
    // An address that is being written stays, also when others take its words away.
    if (!rect || from === to) return active && asking ? place() : hide();
    const box = formats.box(), { top } = box.getBoundingClientRect(), words = `${from},${to}`;
    // The same words stay beside the line the mouse was let go on, also once they have a mark.
    if (release !== undefined) released = { words, y: release - top };
    else if (released?.words === words) release = released.y + top;
    const at = selectedLine(box, rect, release, formats.lines?.());
    watch(box);
    offset = at.top + at.height / 2 - top;
    active = true;
    refresh();
    place();
  }

  function label(edited = false) {
    removing = !!original && !edited;
    save.textContent = removing ? 'Remove' : original ? 'Save' : 'Add';
    reason.hidden = true;
    input.removeAttribute('aria-invalid');
  }

  function ask() {
    if (!asking) {
      const state = formats.state();
      original = input.value = state.mixedLink ? '' : state.href;
      label();
      asking = true;
      if (active) place();
      else show();
    }
    if (asking) { mark(); input.focus(); input.select(); }
  }
  function mark() { chosen.mark(formats.box(), formats.lines?.() ?? [formats.rect()]); }

  function back() {
    asking = false;
    chosen.clear();
    reason.hidden = true;
    formats.focus();
    show();
  }

  function submit() {
    const address = removing ? '' : completeAddress('href', input.value.trim());
    const error = !address && !removing ? 'Paste or type a link.' : formats.link(address);
    if (!error) return back();
    reason.textContent = error;
    reason.hidden = false;
    input.setAttribute('aria-invalid', 'true');
    place();
    input.focus();
  }

  save.addEventListener('click', submit, opts);
  input.addEventListener('input', () => label(true), opts);
  // When the field is below the text, its presses would also reach the canvas.
  for (const name of ['pointerdown', 'click', 'dblclick'])
    line.addEventListener(name, e => e.stopPropagation(), opts);
  line.addEventListener('mousedown', e => { if (e.target !== input) e.preventDefault(); }, opts);
  line.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'Escape') {
      if (asking) { back(); left = true; }
      else { formats.focus(); hide(); }
    } else if (e.key === 'Enter' && e.target === input) submit();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }, opts);

  // In an embed before BarkUI upgrades the toolbar, keep the same single stop and arrow keys.
  if (!view.customElements.get('ui-toolbar-button')) bar.addEventListener('keydown', e => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!by || view.customElements.get('ui-toolbar-button')) return;
    const next = (buttons.indexOf(/** @type {HTMLButtonElement} */ (e.target)) + by + 3) % 3;
    buttons.forEach((b, i) => { b.tabIndex = i === next ? 0 : -1; });
    buttons[next].focus();
    e.preventDefault();
  }, opts);

  doc.addEventListener('keydown', e => {
    if (!active || asking || !formats.box().contains(/** @type {Node} */ (e.target))) return;
    if (e.altKey && e.key === 'F10' && !line.hidden) buttons.find(b => b.tabIndex === 0)?.focus();
    else if (e.key === 'Escape' && !line.hidden && left) hide();
    else return;
    e.preventDefault();
    e.stopPropagation();
  }, capture);
  doc.addEventListener('pointerdown', e => {
    const target = /** @type {Node} */ (e.target);
    if (line.contains(target)) return;
    dragging = formats.box().contains(target);
    hide();
  }, capture);
  doc.addEventListener('pointerup', e => {
    if (!dragging) return;
    dragging = false;
    show(e.clientY);
  }, capture);
  doc.addEventListener('pointercancel', () => { dragging = false; }, capture);
  doc.addEventListener('focusin', e => {
    const target = /** @type {Node} */ (e.target);
    if (!line.contains(target) && !formats.box().contains(target)) hide();
  }, capture);
  doc.addEventListener('scroll', place, capture);

  function reflow() {
    if (active && (asking || !line.contains(doc.activeElement))) show();
    else place();
    if (asking) mark();
  }
  view.addEventListener('resize', reflow, opts);
  const resize = view.ResizeObserver && new view.ResizeObserver(reflow);
  /** The box, which is another one after the first mark. */
  let watched;
  function watch(box) {
    if (box === watched) return;
    if (watched) resize?.unobserve(watched);
    resize?.observe(watched = box);
  }
  watch(formats.box());
  for (const panel of doc.querySelectorAll('.inspector')) resize?.observe(panel);
  // Another block that comes, goes or grows above moves the words, and nothing is scrolled.
  const canvas = formats.box().closest('[data-slot=agility-canvas]');
  const drawn = canvas && view.MutationObserver && new view.MutationObserver(reflow);
  if (canvas) resize?.observe(canvas);
  drawn?.observe(canvas, { childList: true });

  const off = formats.onChange(why => {
    if (why === 'renew') return reflow();
    left = false;
    if (why === 'close') dispose();
    else if (why === 'type') hide();
    else if (why === 'ask-link') ask();
    else if (!asking && !dragging) show();
  });
  function dispose() {
    if (stop.signal.aborted) return;
    active = false;
    chosen.clear();
    resize?.disconnect();
    drawn?.disconnect();
    stop.abort();
    off();
    line.remove();
  }
  return dispose;
}
