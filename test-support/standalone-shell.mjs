import { readFileSync } from 'node:fs';
import { createM1Page } from '../src/model/m1-page.js';

class TestElement extends EventTarget {
  attributes = new Map();
  hidden = false;
  textContent = '';

  toggleAttribute(name, enabled) {
    this.attributes.set(name, enabled);
  }

  querySelectorAll() { return []; }
}

export function standaloneFixture(t) {
  const ids = [...readFileSync(new URL('../index.html', import.meta.url), 'utf8').matchAll(/\sid="([^"]+)"/g)];
  const elements = new Map(ids.map(([, id]) => [id, new TestElement()]));
  const details = new TestElement();
  const nav = new TestElement();
  const doc = {
    defaultView: { matchMedia: () => ({ matches: true }) },
    getElementById: (id) => elements.get(id),
    querySelector: (selector) => ({ '.details': details, '.top nav': nav })[selector],
  };
  const restoreSpy = t.mock.fn(() => false);
  const editor = /** @type {import('../src/chrome/standalone-shell.js').ShellEditor} */ (/** @type {unknown} */ (
    Object.assign(new TestElement(), { ownerDocument: doc, readOnly: true, selected: [], checkpoint: () => restoreSpy })
  ));
  const initial = { section: createM1Page(), rev: '1' };
  const fetch = t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (path === '/api/draft' && !options) return Response.json(initial);
    if (path === '/api/draft' && options.method === 'PUT') {
      const { section } = JSON.parse(options.body);
      return Response.json({ section, rev: '2' });
    }
    if (path === '/api/reset' && options.method === 'POST') return Response.json({ ...initial, rev: '3' });
    throw new Error(`Unexpected request: ${path}`);
  });
  const log = t.mock.method(console, 'error', () => {});
  return { doc, editor, details, nav, elements, initial, fetch, log, restoreSpy };
}
