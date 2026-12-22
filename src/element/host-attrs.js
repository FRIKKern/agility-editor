// The <bp-agility> attributes that reflect: each property reads and writes its attribute, and the host mirrors
// skin, scheme and readonly as data- attributes its stylesheet reads. The element adds the attributes with behaviour.
// The host's event channel lives here too: emit, the contract announcement, and the agent proposal door.

import { saveAnswers } from './answers.js';
import { titlesChanged } from './history-view.js';
import { reviewProposal } from './proposal-door.js';

export { locked } from '../chrome/save-lock.js';
export { fenceReviews } from './proposal-door.js';

export class ReflectedAttrs extends HTMLElement {
  static observedAttributes = ['doc-id', 'dataset', 'frame', 'skin', 'scheme', 'contract', 'readonly', 'draft-unsaved',
    'draft-saving'];
  /** @type {import('../model/bound-display.js').FieldTitles} */ #fields;
  /** @type {Record<string, unknown> | undefined} */ #values;
  refreshValues() {}
  get values() { return this.#values; }
  set values(doc) {
    if (this.answers.has('values', doc)) return;
    this.#values = doc;
    this.refreshValues();
  }
  /** What is an answer to a save, and no other page. */
  answers = saveAnswers(() => ({ section: /** @type {any} */ (this).section, values: structuredClone(this.#values) }));
  get fields() { return this.#fields; }
  set fields(list) {
    const was = this.#fields;
    this.#fields = list;
    if (titlesChanged(list, was)) this.refreshValues();
  }
  get docId() { return this.getAttribute('doc-id') ?? ''; }
  set docId(v) { v ? this.setAttribute('doc-id', v) : this.removeAttribute('doc-id'); }
  get skin() { return this.getAttribute('skin') || 'neutral'; }
  set skin(v) { this.setAttribute('skin', v || 'neutral'); }
  get scheme() { return this.getAttribute('scheme') || 'system'; }
  set scheme(v) { this.setAttribute('scheme', v || 'system'); }
  get contract() { return this.getAttribute('contract') ?? '0.1'; }
  set contract(v) { this.setAttribute('contract', v); }
  get supported() { return this.contract === '0.1' || this.contract === '0.2'; }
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

  emit = (/** @type {string} */ name, /** @type {object} */ detail) => {
    if (name === 'ops') this.answers.stepped();
    const EventCtor = this.ownerDocument?.defaultView?.CustomEvent ?? CustomEvent;
    this.dispatchEvent(new EventCtor(`bp-agility:${name}`, { bubbles: true, composed: true, detail }));
  };
}

/** Mirrors skin, scheme and readonly onto the host's data- attributes. @param {ReflectedAttrs} el */
export function syncHostAttrs(el) {
  el.setAttribute('data-skin', el.skin);
  el.setAttribute('data-color-scheme', el.scheme);
  el.toggleAttribute('data-readonly', el.readOnly);
  el.answers.says(el.getAttribute('draft-saving'));
}
