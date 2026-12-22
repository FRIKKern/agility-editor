import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { readFileSync } from 'node:fs';
import { createM1Page } from '../model/m1-page.js';
import { mountBindingPanel } from '../chrome/binding-mount.js';
import { bootStandalone } from '../chrome/standalone-shell.js';
import { initialPage, service } from '../../test-support/field-flow-service.mjs';
import { verifySurfaces } from '../../test-support/field-flow-surfaces.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');
const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const { window } = new JSDOM(html.slice(html.indexOf('<body')), {
  url: 'https://example.org', pretendToBeVisual: true,
});
const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { HTMLElement, customElements, Event, CustomEvent, DOMParser, CSS: { escape: id => id } });
await import('./bp-agility.js');
const link = 'https://example.org/story';
const text = 'Kort sammendrag';

const template = document.body.cloneNode(true);
async function mount(server) {
  document.body.replaceWith(template.cloneNode(true));
  const editor = document.querySelector('bp-agility');
  editor.draftStore = server.store;
  await bootStandalone(editor, [{ id: 'binding', mount({ details, setFields, onBusy }) {
    const panel = mountBindingPanel(editor, details, { onFields: setFields });
    onBusy(busy => busy ? panel.sync() : panel.setFields(editor.fields ?? []));
    return panel.load;
  } }]);
  assert.ok(editor.section, document.querySelector('#draft-error').textContent);
  const get = selector => document.querySelector(selector);
  const status = () => get('#draft-error').textContent;
  const click = async label => {
    const button = get(`ui-button[aria-label="${label}"] [data-slot=button]`);
    assert.ok(button && !button.closest('[hidden],[disabled]'), label + ' ' + status());
    button.click();
    await setImmediate();
  };
  const type = (input, words) => {
    input.value = words;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const pick = async () => {
    editor.select(['p1']);
    const select = get('ui-select[aria-label="Document field"]');
    select.value = 'ingress';
    select.dispatchEvent(new Event('valuechange'));
    await Promise.resolve();
    await click('Fill this block');
  };
  const author = async () => {
    editor.select(['h1']);
    await click('Edit paragraph');
    const area = get('textarea[aria-label="Paragraph text"]');
    type(area, text);
    area.setSelectionRange(0, 4);
    await click('Italic');
    area.setSelectionRange(5, text.length);
    type(get('input[aria-label="Link URL"]'), link);
    await click('Apply link');
    await click('Apply paragraph');
    await click('Lead paragraph');
    assert.equal(editor.section.blocks[0].tone, 'lead', status());
    await click('Use suggested field');
    assert.equal(get('input[aria-label="Field name"]').value, 'ingress');
    assert.equal(get('ui-select[aria-label="Field type"]').value, 'portableDoc');
  };
  const create = async () => {
    await click('Add field and fill this block');
    assert.equal(editor.section.blocks[0].binding?.field, 'ingress', get('#field-binding').textContent);
    assert.equal(editor.fields.length, 1);
    assert.equal(editor.fields[0].title, 'Ingress');
    assert.equal(editor.values.ingress.blocks[0].content[0].marks[0].type, 'italic');
    assert.match(JSON.stringify(editor.values.ingress), /https:\/\/example.org\/story/);
  };
  return { editor, get, click, type, status, author, create, pick };
}

test('mounted rich paragraph, shared value, choice, history and reopen', async () => {
  const server = service();
  const { editor, get, click, type, status, author, create, pick } = await mount(server);
  const layout = editor.section.layout;
  await author();
  await create();
  const initial = structuredClone(editor.values.ingress);
  assert.equal(server.page.fields.length, 1, status());
  editor.undo();
  await setImmediate();
  assert.deepEqual(editor.fields, []);
  assert.deepEqual(editor.values, {});
  assert.equal(editor.section.blocks[0].binding, undefined);
  editor.redo();
  await setImmediate();
  assert.deepEqual(editor.values.ingress, initial);
  assert.equal(editor.fields.length, 1);
  await pick();
  await click('Cancel');
  assert.equal(editor.section.blocks[1].binding, undefined);
  await pick();
  await click('Overwrite with this block');
  assert.match(JSON.stringify(editor.values.ingress), /Another paragraph/);
  editor.undo();
  await setImmediate();
  assert.deepEqual(editor.values.ingress, initial);
  assert.equal(editor.section.blocks[1].binding, undefined);
  await pick();
  await click('Keep existing value');
  assert.deepEqual(editor.values.ingress, initial);
  const paragraphs = () => [...editor.querySelectorAll('[data-block-id] p')];
  assert.deepEqual(paragraphs().map(p => p.textContent), [text, text]);
  assert.notEqual(paragraphs()[0].style.fontSize, paragraphs()[1].style.fontSize);
  await click('Edit paragraph');
  const revised = 'Nytt ' + text;
  type(get('textarea[aria-label="Edit Ingress"]'), revised);
  assert.deepEqual(paragraphs().map(p => p.textContent), [revised, revised]);
  await click('Apply paragraph');
  assert.equal(status(), '');
  assert.deepEqual(editor.section.layout, layout);
  assert.deepEqual(editor.section.blocks.map(b => b.tone), ['lead', undefined]);
  await click('Stop filling this block');
  assert.equal(editor.section.blocks[1].binding, undefined);
  editor.undo();
  await setImmediate();
  assert.equal(editor.section.blocks[1].binding.field, 'ingress');
  editor.redo();
  await setImmediate();
  assert.equal(editor.section.blocks[1].binding, undefined);
  editor.undo();
  await setImmediate();
  await verifySurfaces(server.page, revised, link);
  const fresh = await mount(server);
  assert.deepEqual(fresh.editor.section, editor.section);
  assert.deepEqual(fresh.editor.values, editor.values);
  assert.deepEqual(fresh.editor.fields, editor.fields);
  assert.equal(fresh.editor.querySelectorAll('p em').length, 2);
  assert.equal(fresh.editor.querySelectorAll(`p a[href="${link}"]`).length, 2);
  assert.equal(fresh.editor.querySelector('[data-block-id=p1] p').textContent, revised);
  fresh.editor.undo();
  await setImmediate();
  assert.deepEqual(fresh.editor.values.ingress, initial);
  assert.deepEqual(fresh.editor.section.layout, layout);
  fresh.editor.redo();
  await setImmediate();
  assert.deepEqual(fresh.editor.values, editor.values);
});

test('manual name carries plain words, and cancel discards an in-place preview', async () => {
  const ui = await mount(service());
  ui.editor.select(['p1']);
  ui.type(ui.get('input[aria-label="Field name"]'), 'summary');
  ui.type(ui.get('input[aria-label="Field title"]'), 'Summary');
  await ui.click('Add field and fill this block');
  assert.equal(ui.editor.values.summary, 'Another paragraph', ui.get('#field-binding').textContent);
  await ui.click('Edit paragraph');
  ui.type(ui.get('textarea[aria-label="Edit Summary"]'), 'Preview');
  await ui.click('Cancel paragraph');
  assert.equal(ui.get('[data-block-id=p1] p').textContent, 'Another paragraph');
  assert.equal(ui.editor.values.summary, 'Another paragraph');
});

test('draft scope, revision receipts and unrelated sections survive an atomic edit', async () => {
  const page = initialPage();
  const other = { ...page.sections[0], id: 'more', blocks: [] };
  other.layout = structuredClone(other.layout);
  for (const frame of Object.values(other.layout.frames)) if (frame.places) frame.places = {};
  page.sections.push(other);
  const server = service(page);
  const draft = await server.store.load();
  server.fail(412);
  await assert.rejects(server.store.save(draft), { rev: 'current-rev' });
  assert.equal(draft.rev, 'a');
  server.fail(409);
  await assert.rejects(server.store.save(draft), { rev: 'newer' });
  server.fail(0);
  const next = await server.store.save({ ...draft, values: { sections: 'Kept', _id: 'Independent' } });
  assert.equal(next.rev, 'aa');
  assert.deepEqual(server.page.sections[1], other);
  assert.deepEqual(server.page.values, { sections: 'Kept', _id: 'Independent' });
});

for (const status of [401, 403, 409, 412, 422, 'abort', 'offline']) {
  test(`atomic create survives ${status} without a separate schema write`, async () => {
    const server = service();
    const ui = await mount(server);
    await ui.author();
    const before = structuredClone(server.page);
    const calls = server.posts.length;
    server.fail(status);
    await ui.create();
    assert.equal(server.posts.length, calls + 1);
    assert.deepEqual(server.page, before);
    assert.equal(server.page.fields.length, 0);
    assert.deepEqual(server.page.values, {});
    assert.deepEqual(server.posts.at(-1).set.values, ui.editor.values);
    assert.deepEqual(server.posts.at(-1).set.fields, ui.editor.fields);
    assert.deepEqual(server.posts.at(-1).set.sections[0], ui.editor.section);
    assert.ok(ui.editor.hasAttribute('draft-unsaved'));
    assert.match(ui.status(), /still here/);
    const local = structuredClone(ui.editor.values);
    if (status === 409 || status === 412) {
      assert.equal(ui.editor.getAttribute('draft-unsaved'), 'conflict');
      assert.equal(ui.get('#retry-save').hidden, true);
    } else {
      server.fail(0);
      ui.get('#retry-save').dispatchEvent(new Event('action'));
      await setImmediate();
      assert.deepEqual(server.page.values, local);
      assert.equal(server.page.fields.length, 1);
    }
    assert.deepEqual(ui.editor.values, local);
  });
}

test('field name precedes paragraph actions in document order', async () => {
  const { editor, get } = await mount(service());
  editor.select(['p1']);
  const name = get('input[aria-label="Field name"]');
  for (const label of ['Edit paragraph', 'Lead paragraph', 'Use suggested field']) {
    const action = get(`ui-button[aria-label="${label}"]`);
    assert.ok(name.compareDocumentPosition(action) & window.Node.DOCUMENT_POSITION_FOLLOWING, label);
  }
});

test('choosing another block puts the form’s words in the page as one step, and allows another edit', async () => {
  const { editor, get, click, type } = await mount(service());
  editor.select(['p1']);
  await click('Edit paragraph');
  type(get('textarea[aria-label="Paragraph text"]'), 'Preview');
  editor.select(['h1']);
  await Promise.resolve();
  assert.ok(!get('[role=group][aria-label="Edit paragraph"]'));
  assert.equal(get('[data-block-id=p1] p').textContent, 'Preview');
  assert.deepEqual(editor.selected, ['h1'], 'the other block stays chosen');
  editor.undo();
  assert.equal(get('[data-block-id=p1] p').textContent, 'Another paragraph');
  editor.select(['h1']);
  await click('Edit paragraph');
  assert.equal(get('textarea[aria-label="Paragraph text"]').value, 'Draft');
  await click('Cancel paragraph');
});

test('a refused paragraph binding reports the proposed field and its rollback', () => {
  const editor = document.createElement('bp-agility');
  document.body.replaceChildren(editor);
  editor.section = createM1Page();
  const reported = [];
  const panel = mountBindingPanel(editor, document.body, {
    fields: [{ name: 'title', title: 'Title', type: 'string' }],
    onFields: list => reported.push(list.map(field => field.name)),
  });
  const add = (id, name) => {
    editor.select([id]);
    for (const label of ['Field name', 'Field title']) {
      const input = document.querySelector(`input[aria-label="${label}"]`);
      input.value = name;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    document.querySelector('ui-button[aria-label="Add field and fill this block"] [data-slot=button]').click();
  };
  add('h1', 'headline');
  editor.accept = () => ({ rev: 'server-1' });
  add('p1', 'lead');
  assert.deepEqual(reported, [['title', 'headline'], ['title', 'headline', 'lead'], ['title', 'headline']]);
  assert.deepEqual(panel.fields.map(field => field.name), ['title', 'headline']);
  assert.equal(editor.section.blocks.find(block => block.id === 'p1').binding, undefined);
  panel.destroy();
});
