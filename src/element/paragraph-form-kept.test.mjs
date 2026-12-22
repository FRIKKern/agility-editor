// "Edit paragraph", the form below the page, stores what the author didn't change as it was, as the text on the page
// does, and takes the same addresses.
import assert from 'node:assert/strict';
import test from 'node:test';
import { startPage } from '../../scripts/lib/start-page.mjs';
import { paperPage } from '../../test-support/paper-editor.mjs';
import { fieldFlow } from '../chrome/field-flow.js';
import { mountParagraphEditor } from '../chrome/paragraph-editor.js';

const { window, document } = await paperPage(); // The shared editor never arrives, so the form is there.
const stored = () => ({ version: 3, blocks: [{ type: 'paragraph', align: 'end', content: [
  { type: 'text', text: 'Read ', id: 'r1' }, { type: 'text', text: 'the guide', attrs: { size: 2 },
    marks: [{ type: 'link', href: 'https://example.org/guide', title: 'The guide' }] }] }] });

function mount(t, fields) {
  const el = /** @type {any} */ (document.createElement('bp-agility')), section = startPage();
  const panel = document.createElement('div'), p1 = section.blocks.find((block) => block.id === 'p1');
  delete p1.text;
  Object.assign(p1, fields);
  document.querySelector('main').append(el, panel);
  t.after(() => document.querySelector('main').replaceChildren());
  el.section = section;
  el.focusBlock('p1');
  const form = mountParagraphEditor(el, panel, fieldFlow(el, []), []);
  form.sync();
  const press = (/** @type {string} */ label) =>
    document.querySelector(`ui-button[aria-label="${label}"] [data-slot="button"]`).click();
  const write = (/** @type {string} */ name, /** @type {string} */ words) => {
    const input = document.querySelector(`[aria-label="${name}"]:is(input, textarea)`);
    input.value = words;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
    return input;
  };
  const block = () => el.section.blocks.find((b) => b.id === 'p1');
  return { el, panel, press, write, block, area: () => document.querySelector('[aria-label="Paragraph text"]') };
}

for (const field of ['content', 'text']) test(`an edit in the form keeps every other key of ${field}`, (t) => {
  const other = field === 'text' ? 'content' : 'text';
  const { press, write, block } = mount(t, { [field]: stored(), [other]: null });
  press('Edit paragraph');
  write('Paragraph text', 'Reread the guide');
  press('Apply paragraph');
  const want = stored();
  want.blocks[0].content[0].text = 'Reread ';
  assert.deepEqual([block()[field], block()[other]], [want, null]);
});

test('a paragraph with two texts does not open in the form', (t) => {
  const { el, press, area, panel } = mount(t, { text: 'Plain', content: stored() });
  const before = structuredClone(el.section);
  press('Edit paragraph');
  assert.equal(area(), null);
  assert.match(panel.textContent, /Only single paragraphs/);
  assert.deepEqual(el.section, before);
});

test('the form takes the addresses the link field takes', (t) => {
  const { press, write, area, block } = mount(t, { text: 'Read this' });
  press('Edit paragraph');
  const words = /** @type {any} */ (area().matches('textarea') ? area() : area().querySelector('textarea'));
  for (const [href, taken] of [['https://user:pass@example.org/a', false], ['https://example.org/a', true]]) {
    words.setSelectionRange(5, 9);
    write('Link URL', String(href));
    press('Apply link');
    const form = document.querySelector('[role=group][aria-label="Edit paragraph"]');
    assert.equal(/valid link/.test(form.textContent), !taken);
  }
  press('Apply paragraph');
  assert.equal(block().content.blocks[0].content[1].marks[0].href, 'https://example.org/a');
});
