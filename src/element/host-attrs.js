// The <bp-agility> attributes that only reflect: each property reads and writes its attribute, and the host mirrors
// skin, scheme and readonly as data- attributes its stylesheet reads. The element adds the attributes with behaviour.

export class ReflectedAttrs extends HTMLElement {
  get docId() { return this.getAttribute('doc-id') ?? ''; }
  set docId(v) { v ? this.setAttribute('doc-id', v) : this.removeAttribute('doc-id'); }
  get skin() { return this.getAttribute('skin') || 'neutral'; }
  set skin(v) { this.setAttribute('skin', v || 'neutral'); }
  get scheme() { return this.getAttribute('scheme') || 'system'; }
  set scheme(v) { this.setAttribute('scheme', v || 'system'); }
  get contract() { return this.getAttribute('contract') || '0.1'; }
  set contract(v) { this.setAttribute('contract', v || '0.1'); }
  get readOnly() { return this.hasAttribute('readonly'); }
  set readOnly(v) { this.toggleAttribute('readonly', !!v); }
}

/** Mirrors skin, scheme and readonly onto the host's data- attributes. @param {ReflectedAttrs} el */
export function syncHostAttrs(el) {
  el.setAttribute('data-skin', el.skin);
  el.setAttribute('data-color-scheme', el.scheme);
  el.toggleAttribute('data-readonly', el.readOnly);
}
