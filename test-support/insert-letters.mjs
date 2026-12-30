import { equal } from 'node:assert/strict';
import { mount } from '../src/chrome/palette-mount.js';
import { initialPage } from './field-flow-service.mjs';
import { quiet, view } from './held-saves.mjs';

const doc = view.document, at = () => doc.activeElement;
const key = (key, props) => at().dispatchEvent(new view.KeyboardEvent('keydown',
  { key, bubbles: true, cancelable: true, ...props }));
// jsdom leaves native text insertion to us. Only the focused field gets an uncancelled key.
function type(text) {
  for (const ch of text) {
    const box = at();
    if (!key(ch) || !box.matches('textarea,input') || box.readOnly || box.disabled) continue;
    box.setRangeText(ch, box.selectionStart, box.selectionEnd, 'end');
    box.dispatchEvent(new view.InputEvent('input', { bubbles: true, data: ch, inputType: 'insertText' }));
  }
}

function add(kind, immediate = false, core = false) {
  const editor = doc.createElement('bp-agility'), nav = doc.createElement('nav');
  doc.body.replaceChildren(nav, editor);
  const before = initialPage().sections[0], gate = Promise.withResolvers(), sent = [];
  if (core) editor.contract = '0.2';
  editor.section = before;
  editor.focusBlock('p1');
  editor.accept = ops => {
    sent.push(ops);
    return sent.length === 1 && !immediate ? gate.promise : { rev: String(sent.length) };
  };
  const palette = mount({ doc, editor, nav });
  function choose(name) {
    palette.open();
    if (core) {
      const search = palette.panel.querySelector('input[type=search]');
      search.focus();
      search.value = name;
      search.dispatchEvent(new view.Event('input', { bubbles: true }));
      key('Enter');
      return;
    }
    const button = palette.panel.querySelector('[data-template-id=' + name + '] [data-slot=button]');
    button.tabIndex = 0;
    button.focus();
    button.click();
  }
  choose(kind);
  equal(sent.length, 1);
  if (!immediate) equal(at(), palette.trigger);
  const id = kind + '-block-1';
  const words = (section = editor.section) => {
    const block = section.blocks.find(b => b.id === id);
    return block?.heading ?? block?.text;
  };
  const note = () => [...editor.querySelectorAll('[data-slot=agility-said-line] > div')]
    .filter(el => !el.closest('[hidden]')).map(el => el.textContent).join(' ');
  const yes = async () => { gate.resolve({ rev: '1', field_revs: {} }); await quiet(); };
  return { editor, before, id, choose, gate, words, note, sent, yes };
}

export { add, at, doc, key, type };
