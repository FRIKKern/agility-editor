import { readFileSync } from 'node:fs';
import { createM1Page } from '../src/model/m1-page.js';

class TestElement extends EventTarget {
  /** @type {{ activeElement: TestElement | null }} */
  ownerDocument;
  attributes = new Map();
  hidden = false;
  /** @type {boolean | undefined} a dialog's open state */
  open;
  textContent = '';
  /** @type {Record<string, string>} */ style = {};
  /** @type {unknown[]} */ children = [];
  /** @type {Record<string, string>} */ dataset = {};
  classList = { add() {} };

  append(...nodes) { this.children.push(...nodes); }
  prepend(...nodes) { this.children.unshift(...nodes); }
  after() {}
  replaceChildren(...nodes) { this.children = nodes; }

  toggleAttribute(name, enabled) {
    this.attributes.set(name, enabled);
  }

  hasAttribute(name) { return ![undefined, false].includes(this.attributes.get(name)); }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) { this.attributes.delete(name); }
  querySelectorAll() { return []; }
  contains(node) { return this === node; }
  focus() { this.ownerDocument.activeElement = this; }
  getBoundingClientRect() { return { top: 0, bottom: 0 }; }
  scrollIntoView() {}
}

export function standaloneFixture(t) {
  const ids = [...readFileSync(new URL('../index.html', import.meta.url), 'utf8').matchAll(/\sid="([^"]+)"/g)];
  const elements = new Map(ids.map(([, id]) => [id, new TestElement()]));
  const details = new TestElement();
  const inspector = new TestElement();
  const nav = new TestElement();
  const doc = {
    activeElement: null,
    defaultView: Object.assign(new EventTarget(), { matchMedia: () => ({ matches: true }) }),
    getElementById: (id) => elements.get(id),
    createElement: () => Object.assign(new TestElement(), { ownerDocument: doc }),
    querySelector: (selector) => ({ '.details': details, '.inspector': inspector, '.top nav': nav })[selector],
  };
  for (const element of elements.values()) element.ownerDocument = doc;
  /** @typedef {import('../src/chrome/standalone-shell.js').ShellEditor} ShellEditor */
  /** @typedef {import('../src/chrome/standalone-shell.js').ProofBundle} ProofBundle */
  const editor = /** @type {ShellEditor & { proofBundle: ProofBundle | null }} */ (/** @type {unknown} */ (
    Object.assign(new TestElement(), {
      ownerDocument: doc, rev: '0', selected: [], proofBundle: null,
      setProof(bundle) { this.proofBundle = bundle; },
      isProofClean() { return this.proofBundle?.status === 'pass' && String(this.proofBundle.rev) === this.rev; },
    })
  ));
  // As the element does (../src/element/host-attrs.js): the host's read-only, or a save on its way.
  let held = true;
  Object.defineProperty(editor, 'readOnly', { configurable: true,
    get: () => held || editor.hasAttribute('draft-saving'), set: (on) => { held = on; } });
  const initial = { section: createM1Page(), rev: '1' };
  const fetch = t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (path === '/api/draft' && !options?.method) return Response.json(initial);
    if (path === '/api/draft' && options.method === 'PUT') {
      const { section } = JSON.parse(options.body);
      return Response.json({ section, rev: '2' });
    }
    if (path === '/api/reset' && options.method === 'POST') return Response.json({ ...initial, rev: '3' });
    throw new Error(`Unexpected request: ${path}`);
  });
  const log = t.mock.method(console, 'error', () => {});
  // A page that is left doesn't try a save again.
  t.after(() => { doc.defaultView.dispatchEvent(new Event('pagehide')); });
  return { doc, editor, details, inspector, nav, elements, initial, fetch, log };
}

/** Presses Reset and answers its confirmation with Reset, as the dialog's openchange reports it. */
export function pressReset(/** @type {Map<string, EventTarget>} */ elements) {
  elements.get('reset').dispatchEvent(new Event('click'));
  const answer = { value: false, reason: 'close-press', returnValue: 'reset' };
  elements.get('reset-dialog').dispatchEvent(new CustomEvent('openchange', { detail: answer }));
}

/** Keeps the parts the shell makes (the conflict's): each by its id, and its dialog. @param {any} doc */
export function madeParts(doc) {
  /** @type {Map<string, any>} */ const made = new Map();
  const create = doc.createElement;
  doc.createElement = (/** @type {string} */ tag) => {
    const node = create(tag);
    const set = node.setAttribute.bind(node);
    node.setAttribute = (/** @type {string} */ name, /** @type {string} */ value) => {
      if (name === 'id') made.set(value, node);
      set(name, value);
    };
    // The conflict's is made first.
    if (tag === 'ui-dialog' && !made.has('dialog')) made.set('dialog', node);
    return node;
  };
  return made;
}
