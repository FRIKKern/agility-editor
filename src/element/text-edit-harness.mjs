// Grows the embed harness's stub DOM by what the canvas's in-place text box touches, and the helpers its tests share.
import { createM1Page } from '../model/m1-page.js';
import { dispatchFrom, mount } from './embed-harness.mjs';

export { createM1Page, dispatchFrom, mount };

// The stub DOM grows just what the in-place text box touches: children, words and the box's own methods.
const Stub = /** @type {any} */ (Object.getPrototypeOf(mount().doc.body)).constructor;
Object.defineProperty(Stub.prototype, 'firstElementChild', { get() { return this.childNodes[0] ?? null; } });
Object.assign(Stub.prototype, {
  /** @this {any} */
  appendChild(child) { this.append(child); return child; },
  /** @this {any} */
  replaceChildren(...nodes) {
    for (const child of [...this.childNodes]) child.remove();
    this.textContent = '';
    this.append(...nodes);
  },
  /** @this {any} */
  setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; },
});
// Focus moves as a browser moves it: the element that had focus gets a blur event first.
const { focus } = Stub.prototype;
Object.assign(Stub.prototype, {
  /** @this {any} */
  blur() {
    if (this.ownerDocument.activeElement !== this) return;
    this.ownerDocument.activeElement = null;
    this.dispatchEvent(new Event('blur'));
  },
  /** @this {any} */
  focus(options) {
    const prev = this.ownerDocument.activeElement;
    if (prev && prev !== this) prev.blur();
    focus.call(this, options);
  },
});

export const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
/** @returns {any} */
export const node = (el, id) => el.querySelector(`[data-block-id="${id}"]`);
export const words = (el, id) => node(el, id).childNodes[0].textContent;
/** @returns {any} */
export const box = (el, id) => node(el, id).childNodes[0].childNodes.find((child) => child.localName === 'textarea');
export const key = (target, name, props = {}) => dispatchFrom(target, 'keydown', { key: name, ...props });
export const field = (el, id, name) => el.section.blocks.find((block) => block.id === id)[name];
/** @returns {any} */
export const status = (el) => el.querySelector('[data-slot="agility-status"]');
/** Why a text wasn't taken: seen in the bar. @returns {any} */
export const notTaken = (el) => el.querySelector('[data-slot="agility-not-taken"]');
export const edits = (details) =>
  details('ops').map(({ ops }) => ops.map(({ op, id, set, area }) => ({ op, id, set, area })));

export function editing(id, section) {
  const page = mount({}, section);
  page.el.focusBlock(id);
  const enter = key(page.doc.activeElement, 'Enter');
  return { ...page, enter, area: box(page.el, id) };
}
