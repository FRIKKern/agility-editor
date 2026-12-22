// Every template from + Block: it stops a publish while readers would get its words, and never otherwise; and an
// author can always get out of it, also when the block is filled from a field.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { blockHtml } from '../src/canvas/page-render.js';
import { COMPOSITIONS, QUESTION } from '../src/core/block-template-catalog.js';
import { instantiateTemplate } from '../src/core/block-templates.js';
import { starterBlocks } from '../src/core/starter-blocks.js';
import { readerState } from '../src/model/bound-display.js';
import { savedDraft } from '../test-support/barkpark-publish.mjs';
import { document, mountPanel as mount, STEP } from '../test-support/publish-panel.mjs';

const EMPTY = /** @type {any} */ ({ schema: { type: 'document', fields: [] }, doc: {} });
const FIELDS = [{ name: 'intro', title: 'Intro', type: 'string' }];
const IDS = COMPOSITIONS.map(({ metadata }) => metadata.id);
const LINK = 'https://barkpark.example/visit', EXAMPLE = 'https://example.com/';
/** All the words templates start with. */
const WORDS = [QUESTION, ...COMPOSITIONS.flatMap(({ members }) => members.flatMap(({ block }) =>
  ['heading', 'text', 'title', 'label', 'items', 'intro'].flatMap((slot) => /** @type {any} */ (block)[slot] ?? [])))]
  .filter(Boolean);

/** A saved page with the template in it. @param {string} id @param {any} [binding] @param {string} [value] */
function withTemplate(id, binding, value) {
  const draft = /** @type {any} */ (savedDraft());
  const { state, blockIds } = instantiateTemplate(id, { section: draft.sections[0], ...EMPTY });
  const section = structuredClone(/** @type {any} */ (state.section));
  for (const block of section.blocks) {
    if (!blockIds.includes(block.id)) continue;
    if (binding) block.binding = binding;
  }
  draft.sections[0] = section;
  return { draft: value === undefined ? draft : { ...draft, fields: FIELDS, values: { intro: value } }, section, blockIds };
}
/** What the live page says in the template's blocks. @param {any} section @param {any} values */
function live(section, values) {
  const { section: shown } = readerState(section, FIELDS, values), box = document.createElement('div');
  return shown.blocks.map((/** @type {any} */ block) => {
    box.innerHTML = blockHtml(block, FIELDS, new Set());
    return { id: block.id, texts: [...box.querySelectorAll('*')].map((node) => node.textContent?.trim()),
      example: box.querySelector('a')?.getAttribute('href') === EXAMPLE };
  });
}

test('a block stops a publish when the live page shows a template’s words or its link in it, and only then', () => {
  let stopped = 0, open = 0;
  for (const id of IDS) {
    for (const binding of [undefined, { field: 'intro' }, { field: 'intro', mode: 'text' }]) {
      for (const value of binding ? ['Trail is open today', 'Write a heading', 'Write a paragraph.',
        'Write the first point.', 'Add form instructions.', ''] : ['']) {
        const { section } = withTemplate(id, binding), values = { intro: value };
        const found = starterBlocks({ section, fields: FIELDS, values }).map((each) => each.id);
        // A template's words in another kind of block are an author's own: only its own kind's count.
        const kinds = (/** @type {string} */ block) => COMPOSITIONS.flatMap(({ members }) => members)
          .filter((member) => member.block.type === section.blocks.find((/** @type {any} */ b) => b.id === block).type)
          .flatMap(({ block: b }) => Object.values(b).flat()).concat(QUESTION);
        const seen = live(section, values).filter(({ id: at, texts, example }) => example
          || texts.some((text) => WORDS.includes(text ?? '') && kinds(at).includes(text ?? ''))).map((each) => each.id);
        assert.deepEqual(found, seen, `${id}, ${JSON.stringify(binding)}, “${value}”`);
        found.length ? stopped += 1 : open += 1;
      }
    }
  }
  assert.ok(stopped > 40 && open > 40, `${stopped} stop, ${open} don’t`);
});

/** Words of one's own in every place that a block of this kind has. @param {any} block */
function own({ type, tone, items, questions }) {
  const text = 'Trail news';
  if (type === 'heading') return { heading: text };
  if (type === 'action') return { label: text };
  if (type === 'list') return { items: items.map(() => text) };
  if (type === 'form') return { title: text, intro: text,
    questions: questions.map((/** @type {any} */ each) => ({ ...each, prompt: text })) };
  return tone === 'metric' ? { title: '48 %', text } : { text };
}

for (const [how, binding, value] of /** @type {[string, any?, string?][]} */ ([['write'], ['delete'],
  ['fill from a field with own words, then write', { field: 'intro', mode: 'text' }, 'Trail is open today'],
  ['fill from a field with starter words, then write', { field: 'intro', mode: 'text' }, 'Write a heading']])) {
  test(`${how}: from every template the author gets to a page that can be published`, async (t) => {
    let went = 0;
    for (const id of IDS) {
      const { draft, section, blockIds } = withTemplate(id, binding, value), at = `${how}: ${id}`;
      const { app, press, check, buttons, place } = await mount(t, { draft });
      const stops = starterBlocks({ section, fields: draft.fields, values: draft.values });
      assert.equal(app.publishFix.length, stops.length, at);
      if (!binding && id !== 'image') assert.ok(stops.length, `${at} stops`);
      for (let turn = 0; app.publishFix.length; turn += 1) {
        assert.ok(turn < 12, `${at} has a way out`);
        const [{ id: block, name }] = app.publishFix, says = app.publishBlock;
        /** @type {any} */ let opened;
        app.editor.addEventListener('bp-agility:edit-block', (/** @type {any} */ event) => { opened = event.detail; },
          { once: true });
        await press(`Go to ${name}`);
        assert.deepEqual(app.editor.selected, [block], at);
        const linkLeft = /^Action .* leads to|link an address of its own/.test(says) && !/Write something/.test(says);
        assert.equal(opened?.field, linkLeft ? 'href' : undefined, `${at}: ${says}`);
        went += 1;
        const now = app.editor.section.blocks.find((/** @type {any} */ each) => each.id === block);
        // It does what the sentence says.
        if (/top filling/.test(says)) {
          assert.ok(now.binding, `${at}: ${says}`);
          assert.ok(app.editor.apply({ op: 'clear-block-binding', id: block }, 'Stopped'));
        } else assert.match(says, now.binding ? /(there|of its own)\.$/ : /(there|of its own), or delete the block\.$/, at);
        if (how === 'delete') assert.ok(app.editor.deleteBlock(), at);
        else {
          // One thing at a time: the link has a turn of its own.
          const set = /** @type {any} */ (linkLeft ? { href: LINK } : own(now));
          // While the block is filled, these are locked.
          if (now.binding) for (const slot of ['text', 'intro']) delete set[slot];
          assert.ok(app.editor.apply({ op: 'patch-block', id: block, set }, 'Wrote'), at);
        }
        await app.save();
      }
      check();
      await pause(5);
      assert.deepEqual([app.publishBlock, buttons()], ['', [STEP]], at);
      assert.ok(blockIds.length);
      app.destroy();
      place.replaceChildren();
    }
    assert.ok(went > 5, `${went} blocks`);
  });
}
