import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createM1Page } from '../model/m1-page.js';

// Stub the DOM used by mounting, rendering and focus. Event dispatch uses Node's EventTarget and CustomEvent.
class StubElement extends EventTarget {
  static observedAttributes = [];
  nodeType = 1;
  dataset = {};
  style = { setProperty() {} };
  /** @type {StubElement[]} */ childNodes = [];
  /** @type {StubElement | null} */ parentNode = null;
  /** @type {Map<string, string>} */ #attributes = new Map();

  constructor(ownerDocument = new StubDocument()) {
    super();
    this.ownerDocument = ownerDocument;
  }

  get parentElement() { return this.parentNode; }
  get isConnected() { return this === this.ownerDocument.body || Boolean(this.parentNode?.isConnected); }
  getAttribute(name) {
    const dataKey = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
    return this.#attributes.get(name) ?? (name.startsWith('data-') ? this.dataset[dataKey] : null) ?? null;
  }
  hasAttribute(name) { return this.getAttribute(name) !== null; }
  setAttribute(name, value) { this.#writeAttribute(name, String(value)); }
  removeAttribute(name) { this.#writeAttribute(name, null); }
  toggleAttribute(name, force = !this.hasAttribute(name)) {
    if (force && !this.hasAttribute(name)) this.setAttribute(name, '');
    if (!force) this.removeAttribute(name);
    return force;
  }
  #writeAttribute(name, value) {
    const old = this.getAttribute(name);
    if (value === null) this.#attributes.delete(name);
    else this.#attributes.set(name, value);
    if (/** @type {typeof StubElement} */ (this.constructor).observedAttributes.includes(name)) {
      this.attributeChangedCallback(name, old, value);
    }
  }
  attributeChangedCallback(_name, _old, _value) {}
  append(/** @type {StubElement[]} */ ...children) {
    for (const child of children) {
      child.remove();
      child.parentNode = this;
      this.childNodes.push(child);
    }
  }
  remove() {
    const siblings = this.parentNode?.childNodes;
    if (siblings) siblings.splice(siblings.indexOf(this), 1);
    this.parentNode = null;
  }
  contains(node) { return Boolean(node && (node === this || this.childNodes.some((child) => child.contains(node)))); }
  matches(selector) {
    const match = /^\[([\w-]+)="([^"]*)"\]$/.exec(selector);
    assert.ok(match, `Unsupported stub selector ${selector}`);
    return this.getAttribute(match[1]) === match[2];
  }
  closest(selector) { return this.matches(selector) ? this : this.parentNode?.closest(selector) ?? null; }
  /** @returns {StubElement[]} */
  querySelectorAll(selector) {
    return this.childNodes.flatMap((child) => [
      ...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  focus() { this.ownerDocument.activeElement = this; }
  blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null; }
}

class StubDocument {
  body = new StubElement(this);
  /** @type {StubElement | null} */ activeElement = null;
  createElement() { return new StubElement(this); }
}

const elements = new Map();
Object.assign(globalThis, {
  HTMLElement: StubElement,
  customElements: { get: elements.get.bind(elements), define: elements.set.bind(elements) },
  CSS: { escape: (id) => id },
});
const { BpAgility } = await import('./bp-agility.js');

function mount(attrs = {}, section = createM1Page()) {
  const el = new BpAgility();
  const doc = /** @type {StubDocument} */ (/** @type {unknown} */ (el.ownerDocument));
  /** @type {Event[]} */ const events = [];
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
  for (const name of ['ready', 'select', 'ops', 'error']) {
    el.addEventListener(`bp-agility:${name}`, (event) => events.push(event));
  }
  doc.body.append(/** @type {StubElement} */ (/** @type {unknown} */ (el)));
  el.connectedCallback();
  el.section = section;
  const details = (name) => events.filter((event) => event.type === `bp-agility:${name}`).map((event) => {
    assert.ok(event instanceof CustomEvent);
    return event.detail;
  });
  return { el, doc, details };
}

/** @returns {import('../ops/place.js').PlaceOp} */
function move(id = 'h1', area = [1, 3, 4, 13]) { return { op: 'place', frame: 'wide', id, area }; }
const areaOf = (el, id = 'h1') => el.section.layout.frames.wide.places[id].area;

function deferredAccept() {
  /** @type {(result: {rev: string}) => void} */ let resolve;
  /** @type {(error: Error) => void} */ let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function assertError(errors, code) {
  assert.deepEqual(errors, [{ code, message: errors[0]?.message }]);
  assert.match(errors[0].message, /\S/);
}

test('registers bp-agility and reflects the 0.1 host attributes and defaults', () => {
  assert.equal(elements.get('bp-agility'), BpAgility);
  const { el, details } = mount();
  assert.equal(el.docId, '');
  assert.equal(el.getAttribute('dataset'), null);
  assert.equal(el.frame, 'wide');
  assert.equal(el.skin, 'neutral');
  assert.equal(el.scheme, 'system');
  assert.equal(el.contract, '0.1');
  assert.equal(el.readOnly, false);
  assert.equal(el.getAttribute('data-skin'), 'neutral');
  assert.equal(el.getAttribute('data-color-scheme'), 'system');
  assert.equal(el.hasAttribute('data-readonly'), false);
  assert.deepEqual(details('ready'), [{ contract: '0.1' }]);

  el.docId = 'page-home';
  el.setAttribute('dataset', 'production');
  el.setAttribute('frame', 'compact');
  el.setAttribute('skin', 'ember');
  el.setAttribute('scheme', 'dark');
  el.setAttribute('readonly', '');
  assert.equal(el.getAttribute('doc-id'), 'page-home');
  assert.equal(el.getAttribute('dataset'), 'production');
  assert.equal(el.frame, 'compact');
  assert.equal(el.getAttribute('data-skin'), 'ember');
  assert.equal(el.getAttribute('data-color-scheme'), 'dark');
  assert.equal(el.readOnly, true);
  assert.equal(el.hasAttribute('data-readonly'), true);
  el.removeAttribute('skin');
  el.removeAttribute('scheme');
  el.removeAttribute('readonly');
  assert.equal(el.getAttribute('data-skin'), 'neutral');
  assert.equal(el.getAttribute('data-color-scheme'), 'system');
  assert.equal(el.hasAttribute('data-readonly'), false);
});

test('standalone M1 page supports focus, apply, undo and redo', () => {
  const { el, doc, details } = mount();
  const op = move();
  const initial = areaOf(el);
  assert.equal(el.focusBlock('h1'), true);
  assert.equal(doc.activeElement?.getAttribute('data-block-id'), 'h1');
  assert.equal(el.focusBlock('missing'), false);
  assert.deepEqual(details('select'), [{ ids: ['h1'] }]);

  assert.equal(el.apply([op]), true);
  assert.deepEqual(areaOf(el), op.area);
  assert.deepEqual(details('ops'), [{ ops: [{ ...op, section: 's1', ifRev: '0' }], rev: '1' }]);
  el.readOnly = true;
  assert.equal(el.undo(), false);
  el.readOnly = false;
  assert.equal(el.undo(), true);
  assert.deepEqual(areaOf(el), initial);
  el.readOnly = true;
  assert.equal(el.redo(), false);
  el.readOnly = false;
  assert.equal(el.redo(), true);
  assert.deepEqual(areaOf(el), op.area);
  assert.deepEqual(details('ops').map(({ ops, rev }) => [ops[0].ifRev, rev]), [['0', '1'], ['1', '2'], ['2', '3']]);
  assert.equal(el.rev, '3');
  assert.deepEqual(details('error'), []);
});

for (const binding of ['doc-id', 'dataset']) {
  test(`${binding} alone requires an acceptor`, () => {
    const { el, details } = mount({ [binding]: 'bound' }, { ...createM1Page(), _rev: 'server-1' });
    const before = el.section;
    assert.equal(el.apply([move()]), false);
    assertError(details('error'), 'no-acceptor');
    assert.deepEqual(details('ops'), []);
    assert.deepEqual(el.section, before);
    assert.equal(el.rev, 'server-1');
    assert.equal(el.undo(), false);
  });
}

test('readonly blocks edits even with an acceptor', () => {
  const { el, details } = mount({ 'doc-id': 'page-home', readonly: '' });
  let calls = 0;
  el.accept = () => { calls += 1; return { rev: 'server-2' }; };
  const before = el.section;
  assert.equal(el.apply([move()]), false);
  assert.equal(calls, 0);
  assertError(details('error'), 'readonly');
  assert.deepEqual(details('ops'), []);
  assert.deepEqual(el.section, before);
  assert.equal(el.rev, '0');
});

test('bound batches wait for acceptance, clone ops and preserve the host contract through undo and redo', async () => {
  const attrs = { 'doc-id': 'page-home', dataset: 'production', contract: '0.0' };
  const { el, details } = mount(attrs, { ...createM1Page(), _rev: 'server-1' });
  const before = el.section;
  const batch = [move(), move('p1', [4, 3, 7, 13])];
  const expected = batch.map((op) => ({ ...structuredClone(op), section: 's1', ifRev: 'server-1' }));
  let request = deferredAccept();
  let submitted = [], fence = '';
  el.accept = (ops, ifRev) => { submitted = ops; fence = ifRev; return request.promise; };

  assert.deepEqual(details('ready'), [{ contract: '0.0' }]);
  assert.equal(el.apply(batch), true);
  assert.deepEqual(submitted, expected);
  assert.equal(fence, 'server-1');
  assert.deepEqual(details('ops'), []);
  assert.deepEqual(el.section, before);
  assert.equal(el.rev, 'server-1');
  assert.equal(Object.hasOwn(batch[0], 'ifRev'), false);
  batch[0].area[1] = 4;
  batch.pop();
  submitted[0].area[1] = 5;
  request.resolve({ rev: 'server-2' });
  await setImmediate();

  const accepted = details('ops');
  assert.deepEqual(accepted, [{ ops: expected, rev: 'server-2' }]);
  assert.equal(el.rev, 'server-2');
  assert.equal(el.getAttribute('contract'), '0.0');
  accepted[0].ops[0].area[1] = 6;
  const after = el.section;
  assert.deepEqual(areaOf(el), expected[0].area);
  assert.deepEqual(areaOf(el, 'p1'), expected[1].area);

  const history = /** @type {const} */ ([
    ['undo', 'server-2', 'server-3', after, before],
    ['redo', 'server-3', 'server-4', before, after],
  ]);
  for (const [method, prior, next, pending, settled] of history) {
    const count = details('ops').length;
    request = deferredAccept();
    assert.equal(el[method](), true);
    assert.equal(fence, prior);
    assert.deepEqual(submitted.map((op) => op.ifRev), [prior, prior]);
    assert.equal(details('ops').length, count);
    assert.equal(el.rev, prior);
    assert.deepEqual(el.section, pending);
    request.resolve({ rev: next });
    await setImmediate();
    assert.deepEqual(details('ops').slice(count), [{ ops: submitted, rev: next }]);
    assert.equal(el.rev, next);
    assert.deepEqual(el.section, settled);
    assert.equal(el.getAttribute('contract'), '0.0');
  }
  assert.deepEqual(details('ready'), [{ contract: '0.0' }]);
  assert.deepEqual(details('error'), []);
});

for (const [attr, staleAccepts] of Object.entries({ 'doc-id': true, dataset: false })) {
  test(`changing ${attr} invalidates a pending undo and permits a fresh request`, async () => {
    const { el, details } = mount({ 'doc-id': 'page-home', dataset: 'production' });
    const before = el.section;
    el.accept = () => ({ rev: 'server-1' });
    assert.equal(el.apply(move()), true);
    const edited = el.section;
    const stale = deferredAccept(), fresh = deferredAccept();
    el.accept = () => stale.promise;
    assert.equal(el.undo(), true);

    el.setAttribute(attr, 'replacement');
    el.accept = () => fresh.promise;
    assert.equal(el.undo(), true);
    if (staleAccepts) stale.resolve({ rev: 'stale' });
    else stale.reject(new Error('Stale request'));
    await setImmediate();
    assert.equal(el.rev, 'server-1');
    assert.deepEqual(el.section, edited);
    assert.equal(details('ops').length, 1);
    assert.deepEqual(details('error'), []);

    fresh.resolve({ rev: 'server-2' });
    await setImmediate();
    assert.equal(el.rev, 'server-2');
    assert.deepEqual(el.section, before);
    assert.deepEqual(details('ops').map(({ rev }) => rev), ['server-1', 'server-2']);
    assert.deepEqual(details('error'), []);
  });
}
