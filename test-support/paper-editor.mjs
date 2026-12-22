// The real paper editor for tests: its pinned bytes, fetched once per machine and always held to their hash. Once the
// editor is a pinned package these come from node_modules (scripts/lib/paper-editor.mjs).
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ADDRESS, paperEditorBytes, SHA256 } from '../scripts/lib/paper-editor.mjs';

/** The file holding the bytes, for AGILITY_PAPER_EDITOR. */
export async function paperEditorFile() {
  const file = process.env.AGILITY_PAPER_EDITOR ?? join(tmpdir(), `agility-paper-editor-${SHA256}.js`);
  if (!existsSync(file)) {
    const res = await fetch(ADDRESS, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`The paper editor could not be fetched: ${res.status}.`);
    const { body } = paperEditorBytes(Buffer.from(await res.arrayBuffer())), part = `${file}.${process.pid}`;
    writeFileSync(part, body);
    renameSync(part, file);
  }
  paperEditorBytes(readFileSync(file));
  return file;
}

/** A page without layout that <bp-agility> and the real editor both run in. Its script tag is never fetched: a test
 * settles it with `answer`. */
export async function paperPage() {
  const { JSDOM } = createRequire(import.meta.url)('jsdom');
  const { window } = new JSDOM('<!doctype html><meta name="agility-paper-editor" content="/paper-editor/x.js"><main>',
    { pretendToBeVisual: true, runScripts: 'outside-only', url: 'http://localhost/' });
  const box = { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 };
  Object.assign(window.Range.prototype, { getClientRects: () => [], getBoundingClientRect: () => box });
  window.document.elementFromPoint = () => null;
  window.document.hasFocus = () => true;
  window.CSS = { escape: String };
  const names = ['window', 'document', 'HTMLElement', 'customElements', 'Event', 'CustomEvent', 'DOMParser', 'CSS'];
  for (const name of names)
    Object.defineProperty(globalThis, name, { value: window[name], configurable: true, writable: true });
  await import('../src/element/bp-agility.js');
  const { loadPaperEditor } = await import('../src/canvas/paper-editor.js');
  if (window.document.readyState !== 'complete') await new Promise((done) => window.addEventListener('load', done));
  loadPaperEditor(window.document);
  await new Promise((done) => setTimeout(done, 10));
  const script = window.document.querySelector('script');
  return { window, document: window.document, script,
    /** The script arrives. */
    async answer() {
      window.eval(readFileSync(await paperEditorFile(), 'utf8'));
      script.dispatchEvent(new window.Event('load'));
    } };
}

/** What a writer does in the open editor, as events. @param {Awaited<ReturnType<typeof paperPage>>} page */
export function writer({ window, document }) {
  const surface = () => /** @type {any} */ (document.querySelector('.ProseMirror'));
  const settle = () => new Promise((done) => setTimeout(done, 30));
  const codes = { Enter: 13, Escape: 27, Backspace: 8, Tab: 9 };
  async function key(name, props = {}) {
    const event = new window.KeyboardEvent('keydown', { key: name, code: name.length === 1
      ? `Key${name.toUpperCase()}` : name, keyCode: codes[name] ?? name.toUpperCase().charCodeAt(0), bubbles: true,
    cancelable: true, ...props });
    document.activeElement.dispatchEvent(event);
    await settle();
    return event;
  }
  /** Selects characters of the open box, as a browser's own selection. */
  async function select(from, to = from) {
    const { placeCaret } = await import('../src/canvas/paper-editor.js');
    placeCaret(surface().closest('bp-paper-canvas'), from, to);
    document.dispatchEvent(new window.Event('selectionchange'));
    await settle();
  }
  async function paste(html, text, files = []) {
    const event = new window.Event('paste', { bubbles: true, cancelable: true });
    const data = { 'text/html': html, 'text/plain': text };
    Object.defineProperty(event, 'clipboardData', { value: { types: Object.keys(data).filter((k) => data[k]),
      files, items: [], getData: (type) => data[type] ?? '' } });
    surface().dispatchEvent(event);
    await settle();
  }
  /** Typed letters take the formatting at the caret, as pasted ones need not. A page without layout has no typing of
   * its own, so this goes straight to the editor's document. */
  async function type(words) {
    const { view } = surface().closest('bp-paper-canvas')._editor;
    view.dispatch(view.state.tr.insertText(words));
    await settle();
  }
  return { surface, settle, key, select, paste, type };
}
