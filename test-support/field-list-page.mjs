import { createRequire } from 'node:module';
import { renderCanvas } from '../src/canvas/grid.js';
import { blockHtml } from '../src/canvas/page-render.js';
import { readerState } from '../src/model/bound-display.js';
import { createM1Page } from '../src/model/m1-page.js';
import { liveReaderBlock } from '../src/model/reader-words.js';
import { renderMailPlainText } from '../src/ops/mail-envelope.js';
import { renderMailHtml } from '../src/ops/mail-render.js';
import { transformWebToMail } from '../src/ops/mail-transform.js';
import { renderTuiFrame } from '../src/ops/tui-render.js';
import { transformWebToTui } from '../src/ops/tui-transform.js';
import { createBlockInspector } from '../src/chrome/block-inspector.js';
import { unsavedWords } from '../src/chrome/unsaved-words.js';
import { applyBlockBinding } from '../src/ops/block-binding.js';

export const { JSDOM } = createRequire(import.meta.url)('jsdom');
export const fields = [{ name: 'food', title: 'Food' }];

export function page(child) {
  const section = createM1Page();
  section.blocks = [section.blocks[0], { id: 'p1', ...child }];
  return section;
}

export function fromFood(child, fallback = undefined) {
  return applyBlockBinding(page(child), { op: 'set-block-binding', id: 'p1', field: 'food', fallback }).section;
}

export function copyEdit(section, values) {
  const saved = { section: page({ type: 'paragraph', text: 'Before' }), rev: '1', values };
  return unsavedWords({ section, values }, saved).text;
}

export function web(section, values) {
  return blockHtml(liveReaderBlock(section.blocks[1], fields, values), fields, new Set());
}

export function canvas(section, values) {
  const dom = new JSDOM('<!doctype html><div></div>');
  const node = dom.window.document.querySelector('div');
  renderCanvas(node, section, 'wide', { selected: [], lifted: null, fields, values });
  const html = dom.serialize();
  dom.window.close();
  return html;
}

export function email(section, values) {
  const shown = readerState(section, fields, values);
  return checkpoint(shown.section, shown.context);
}

export function checkpoint(section, context) {
  const mail = transformWebToMail(section, context);
  return renderMailHtml(mail.chunks.flatMap(({ nodes }) => nodes), { expectedSpec: mail.ledger });
}

export function terminal(section, values) {
  const shown = readerState(section, fields, values);
  return renderTuiFrame(transformWebToTui(shown.section).nodes, { cols: 80 });
}

export const plain = (section, values = {}) => renderMailPlainText({ ...section, values }, fields);
export function inspector(t) {
  const { window } = new JSDOM();
  const before = globalThis.DOMParser;
  globalThis.DOMParser = window.DOMParser;
  t.after(() => {
    if (before) globalThis.DOMParser = before;
    else Reflect.deleteProperty(globalThis, 'DOMParser');
    window.close();
  });
  const view = createBlockInspector(window.document, { onPatch: () => true });
  window.document.body.append(view.panel);
  return view;
}
