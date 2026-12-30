// "Edit paragraph" in an app: a link keeps its title, and an emoji stays whole, on the page and in what is saved.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { initialPage, service } from '../../test-support/field-flow-service.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { window } = new JSDOM('', { url: 'https://example.org', pretendToBeVisual: true });
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser, CSS: { escape: id => id } });
const { mountAgilityEditor } = await import('./sdk.js');

const map = { type: 'link', href: 'https://example.org/map', title: 'The way there' };
const piece = (text, ...marks) => ({ type: 'text', text, marks });
const paragraph = (...content) => ({ blocks: [{ type: 'paragraph', content }] });
const WAS = paragraph(piece('See '), piece('the map', map), piece(' 👍'), piece('👎', { type: 'italic' }));

test('a wrong address in the form, and then the right one again: the title is still there', async () => {
  const page = initialPage();
  page.sections[0].blocks[1] = /** @type {any} */ ({ id: 'p1', type: 'paragraph', content: WAS });
  const server = service(page);
  document.body.replaceChildren(document.createElement('main'));
  const app = await mountAgilityEditor(document.querySelector('main'), { barkpark: server.options });
  const press = async (label) => {
    document.querySelector(`ui-button[aria-label="${label}"] [data-slot=button]`).click();
    await setImmediate();
  };
  app.editor.select(['p1']);
  await press('Edit paragraph');
  const box = document.querySelector('[aria-label="Edit paragraph"] textarea');
  const address = document.querySelector('[aria-label="Edit paragraph"] input[type=url]');
  for (const href of ['https://example.org/wrong', map.href]) {
    box.setSelectionRange(4, 11);
    address.value = href;
    await press('Apply link');
  }
  box.value = 'Seen the map 👍👎';
  box.dispatchEvent(new Event('input', { bubbles: true }));
  await press('Apply paragraph');
  await app.save();
  const { content } = /** @type {any} */ (server.page.sections[0].blocks[1]);
  assert.deepEqual(content.blocks[0].content[1], piece('the map', map));
});
