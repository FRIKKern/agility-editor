// The <bp-agility> attributes that reflect: each property reads and writes its attribute, and the host mirrors
// skin, scheme and readonly as data- attributes its stylesheet reads. The element adds the attributes with behaviour.
// The host's event channel lives here too: emit, the contract announcement, and the agent proposal door.

import { unlocked } from '../canvas/kept-text.js';
import { locked, supports } from '../chrome/save-lock.js';
import { tellLetters } from '../canvas/letters.js';
import { APP_UNDO } from './app-undo.js';
import { titlesChanged } from './history-view.js';
import { drawFailed, STALE } from './host-local.js';
import { sayStale } from './key-note.js';
import { tellLock } from './locked-said.js';
import { reviewProposal } from './proposal-door.js';
import { notesOwn, receiveEdit } from './receive-door.js';

export { given } from './receive-door.js';
export { locked };
export { fenceReviews } from './proposal-door.js';

export class ReflectedAttrs extends HTMLElement {
  static observedAttributes = ['doc-id', 'dataset', 'frame', 'skin', 'scheme', 'contract', 'readonly', 'draft-unsaved',
    'draft-saving', APP_UNDO];
  /** @type {import('../model/bound-display.js').FieldTitles} */ #fields;
  /** @type {Record<string, unknown> | undefined} */ #values;
  constructor() {
    super();
    tellLetters(this);
    notesOwn(this);
  }
  refreshValues() {}
  get values() { return this.#values; }
  set values(doc) { this.#values = doc; this.#draw(); }
  get fields() { return this.#fields; }
  set fields(list) {
    const was = this.#fields;
    this.#fields = list;
    if (titlesChanged(list, was)) this.#draw();
  }
  /** What was set is kept, and whoever set it goes on, also when the page can't be drawn with it. */
  #draw() {
    try { this.refreshValues(); } catch (error) {
      const canvas = /** @type {HTMLElement | null} */ (this.querySelector('[data-slot="agility-canvas"]'));
      drawFailed(error, () => sayStale(canvas, STALE));
    }
  }
  /** Another name for the element's own `accept`. @type {import('./commit.js').CoreAcceptor | null} */
  get acceptor() { return /** @type {any} */ (this).accept; }
  set acceptor(fn) { /** @type {any} */ (this).accept = fn; }
  get docId() { return this.getAttribute('doc-id') ?? ''; }
  set docId(v) { v ? this.setAttribute('doc-id', v) : this.removeAttribute('doc-id'); }
  get skin() { return this.getAttribute('skin') || 'neutral'; }
  set skin(v) { this.setAttribute('skin', v || 'neutral'); }
  get scheme() { return this.getAttribute('scheme') || 'system'; }
  set scheme(v) { this.setAttribute('scheme', v || 'system'); }
  get contract() { return this.getAttribute('contract') ?? '0.1'; }
  set contract(v) { this.setAttribute('contract', v); }
  get supported() { return supports(this.contract); }
  get readOnly() {
    return !this.supported || this.hasAttribute('readonly') || this.hasAttribute('draft-saving');
  }
  set readOnly(v) { this.toggleAttribute('readonly', !!v); }
  #announced = null;
  disconnectedCallback() { this.#announced = null; }
  connectedCallback() { this.announceContract(true); }
  announceContract(connecting = false) {
    if (!connecting && this.#announced === null) return;
    if (this.#announced === this.contract) return;
    this.#announced = this.contract;
    if (this.supported) this.emit('ready', { contract: this.contract });
    else this.emit('error', { code: 'unsupported-contract', message: `Unsupported contract "${this.contract}"` });
  }

  /** An agent's proposal reaches the person as `bp-agility:proposal` only when it keeps the page valid
   * (proposal-door.js).
   * @param {unknown} proposal */
  reviewProposal(proposal) {
    return reviewProposal(/** @type {import('./bp-agility.js').BpAgility} */ (/** @type {unknown} */ (this)), proposal);
  }

  /** Somebody else's saved change: taken now, or not at all, with why (receive-door.js).
   * @param {import('./receive-door.js').Edit} edit */
  receive(edit) {
    return receiveEdit(/** @type {import('./bp-agility.js').BpAgility} */ (/** @type {unknown} */ (this)), edit);
  }

  emit = (/** @type {string} */ name, /** @type {object} */ detail) => {
    const EventCtor = this.ownerDocument?.defaultView?.CustomEvent ?? CustomEvent;
    this.dispatchEvent(new EventCtor(`bp-agility:${name}`, { bubbles: true, composed: true, detail }));
  };
}

/** Mirrors skin, scheme and readonly onto the host's data- attributes, sends what waited for a locked page, and tells
 * the author of a lock.
 * @param {ReflectedAttrs} el */
export function syncHostAttrs(el) {
  el.setAttribute('data-skin', el.skin);
  el.setAttribute('data-color-scheme', el.scheme);
  el.toggleAttribute('data-readonly', el.readOnly);
  queueMicrotask(() => {
    if (!locked(el)) unlocked(el);
    tellLock(el);
  });
}
