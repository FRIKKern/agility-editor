import { deepEqual, equal, notEqual } from 'node:assert/strict';
import { test } from 'node:test';
import {
  boundField, boundSlots, displayBlock, displaySchema, displaySection, frameWords, noValueText, readerGap, readerState,
} from './bound-display.js';

const heading = { id: 'h1', type: 'heading', level: 1, label: 'Hero', heading: 'Welcome' };
const paragraph = { id: 'p1', type: 'paragraph', text: 'Stored words.', content: 'Older words.' };
const figure = { id: 'img', type: 'figure', src: '/a.png', alt: 'A shape.', caption: 'A caption.' };
const action = { id: 'a1', type: 'action', text: 'Go', href: '/guide' };

test('an unbound block, or one bound to an unsafe path, is shown as it is', () => {
  for (const block of [heading, paragraph, { ...heading, binding: { field: '__proto__' } }, { ...heading,
    binding: 'title' }]) {
    equal(displayBlock(block), block);
  }
  equal(boundField({ ...heading, binding: { field: 'doc.title' } }), 'doc.title');
  equal(boundField({ ...heading, binding: { field: '' } }), '');
});

test('a bound block with no value shows the no-value words in the slot each surface reads', () => {
  const fields = [{ name: 'title', title: 'Page title' }, { name: 'intro', title: ' ' }];
  const words = noValueText('title', fields);
  equal(words, '[Page title: no value yet]');
  const shown = displayBlock({ ...heading, binding: { field: 'title' } }, {}, fields);
  deepEqual(shown, { ...heading, heading: words, text: words, binding: { field: 'title' } });
  deepEqual(displayBlock({ ...paragraph, binding: { field: 'intro' } }, {}, fields),
    { id: 'p1', type: 'paragraph', text: '[intro: no value yet]', binding: { field: 'intro' } });
  deepEqual(displayBlock({ ...figure, child: { src: '/b.png' }, focal: [0.5, 0.5], binding: { field: 'hero' } }),
    { id: 'img', type: 'figure', alt: '[hero: no value yet]', caption: 'A caption.', focal: [0.5, 0.5],
      binding: { field: 'hero' } }, 'the stored picture is not the field\'s: no src or child, the alt says so once');
  equal(displayBlock({ ...figure, binding: { field: 'hero' } }, { hero: '/c.png' }).src, '/c.png',
    'a value still fills the figure');
  const cta = displayBlock({ ...action, label: 'Go now', binding: { field: 'cta' } });
  deepEqual([cta.text, cta.label, cta.href], ['[cta: no value yet]', '[cta: no value yet]', undefined],
    'an action shows the words in `label`, which Email, Terminal and the canvas group name read first');
});

test('cleans field titles before showing them in placeholders', () => {
  equal(noValueText('title', [{ name: 'title', title: 'A\u001b\u202eB' }]), '[A B: no value yet]');
  equal(noValueText('title', [{ name: 'title', title: '\t\u001b\u202e\n' }]), '[title: no value yet]');
});

test('cuts only the title in a no-value placeholder and preserves a recovered path', () => {
  const title = 'A very long field title for the trail guide that keeps going beyond the space available';
  const path = 'section.someVeryLongGroupName.someVeryLongFieldName';
  equal(noValueText(path, [{ name: path, title }]), '[A very long field title for the trail guide…: no value yet]');
  equal(noValueText(path, [{ name: path, title: path }]), `[${path}: no value yet]`);
});

test('a value, then the binding fallback, wins over the no-value words', () => {
  const bound = { ...heading, binding: { field: 'title' } };
  equal(displayBlock(bound, { title: 'From the field' }).heading, 'From the field');
  equal(displayBlock({ ...bound, binding: { field: 'title', fallback: 'Untitled' } }).heading, 'Untitled');
});

test('showing a section copies only what it changes and never edits the saved one', () => {
  const section = { id: 's1', blocks: [{ ...heading, binding: { field: 'title' } }, paragraph] };
  const before = structuredClone(section);
  const shown = displaySection(section);
  deepEqual(section, before);
  notEqual(shown.blocks[0], section.blocks[0]);
  equal(shown.blocks[1], section.blocks[1]);
  equal(displaySection(null), null);
});

test('the display schema names each bound field once, typed to fit its block', () => {
  const section = { blocks: [{ ...heading, binding: { field: 'title' } }, { ...paragraph, binding: { field: 'title' } },
    { ...figure, binding: { field: 'hero' } }, { ...action, binding: { field: 'cta' } }, paragraph] };
  deepEqual(displaySchema(section), { type: 'document', fields: [ // an action binds only a link: a url field
    { name: 'title', title: 'title', type: 'string' }, { name: 'hero', title: 'hero', type: 'image' },
    { name: 'cta', title: 'cta', type: 'url' },
  ] });
  equal(displaySchema({ blocks: [{ ...action, binding: { field: 'cta', mode: 'text' } }] }).fields.length, 0,
    'a mode the action contract refuses names no field');
  deepEqual(displaySchema(undefined), { type: 'document', fields: [] });
});

test('a bound figure with no value keeps its caption and words: only its picture and alt are the field\'s', () => {
  const bound = { ...figure, text: 'Own words.', content: { src: '/b.png' }, binding: { field: 'hero' } };
  const shown = displayBlock(bound);
  deepEqual([shown.caption, shown.text, shown.alt], ['A caption.', 'Own words.', '[hero: no value yet]']);
  deepEqual(['src', 'child', 'content'].filter((slot) => Object.hasOwn(shown, slot)), []);
  // Probing each slot as the inspector's bound-slot finder does: only the alt is filled by the binding, so a bound
  // figure locks Alt text and its Caption stays editable.
  const probe = displayBlock({ ...bound, caption: 'probe', text: 'probe', alt: 'probe' });
  deepEqual(['caption', 'text', 'alt'].filter((slot) => probe[slot] !== 'probe'), ['alt']);
});

test('an empty image slot names the bound field or says it has no image yet', () => {
  const words = noValueText('hero');
  equal(frameWords(displayBlock({ ...figure, binding: { field: 'hero' } })), words);
  equal(frameWords(displayBlock({ ...figure, binding: { field: 'hero' } }, { hero: '/c.png' })), '', 'a value draws');
  equal(frameWords(displayBlock({ ...figure, binding: { field: 'hero', fallback: '/c.png' } })), '');
  equal(frameWords(figure), '');
  equal(frameWords(paragraph), '');
  for (const src of [undefined, '', '  ']) equal(frameWords({ ...figure, src, alt: undefined }), 'No image yet');
  equal(frameWords({ ...figure, type: 'image', src: undefined }), 'A shape.');
  equal(frameWords({ ...figure, src: undefined, alt: undefined, child: { alt: 'A crop.' } }), 'A crop.');
});

test('boundSlots names the slots displayBlock fills with its own words, whatever the block stores', () => {
  const bound = (/** @type {any} */ block, binding = { field: 'title' }) => ({ ...block, binding });
  deepEqual([...boundSlots(bound(heading), ['heading', 'level'])], ['heading']);
  deepEqual([...boundSlots(bound({ ...heading, heading: '[title: no value yet]' }), ['heading'])], ['heading'],
    'stored words that match the placeholder are still the binding\'s');
  deepEqual([...boundSlots(bound(paragraph), ['text'])], ['text']);
  deepEqual([...boundSlots(bound(action), ['text', 'href'])], ['text', 'href']);
  deepEqual([...boundSlots(bound(action, { field: 'cta', mode: 'link' }), ['text', 'href'])], ['text', 'href']);
  deepEqual([...boundSlots(bound(action, { field: 'cta', mode: 'link', fallback: '/x' }), ['text', 'href'])],
    ['href'], 'a fallback fills the mode\'s target');
  const fig = bound(figure);
  const shown = displayBlock(fig);
  const slots = [...boundSlots(fig, ['src', 'alt', 'caption'])];
  deepEqual(slots, ['src', 'alt'], 'a figure gives its picture and one slot of words to the binding');
  equal(shown.alt, '[title: no value yet]');
  deepEqual([...boundSlots(heading, ['heading'])], [], 'unbound');
});

test('a link binding owns the URL, fallback or not; its placeholder owns the words only while it shows', () => {
  const link = { id: 'a', type: 'action', label: 'Read the guide', href: '/guide' };
  const lock = (/** @type {any} */ binding) => [...boundSlots({ ...link, binding }, ['label', 'href'])].sort();
  deepEqual(lock({ field: 'cta', mode: 'link' }), ['href', 'label']);
  deepEqual(lock({ field: 'cta', mode: 'link', fallback: '/fallback' }), ['href']);
  const bound = { ...link, binding: { field: 'cta', fallback: '/fallback' } };
  equal(displayBlock(bound).href, '/fallback');
  equal(displayBlock(bound, { cta: '/live' }).href, '/live');
  equal(link.href, '/guide');
  deepEqual(displayBlock({ ...link, binding: { field: 'cta', mode: 'link', fallback: '/fallback' } }).label,
    'Read the guide', 'the words a fallback leaves are the author\'s');
  deepEqual([...boundSlots({ ...figure, binding: { field: 'pic' } }, ['src', 'alt', 'caption'])].sort(),
    ['alt', 'src'], 'a media binding owns the picture even before it has one');
});

const UNSEEN = 'Readers won’t see it.';

test('readers miss a block bound to a field with no value, and an image with no source; the rest they see', () => {
  const fields = [{ name: 'title', title: 'Form title' }];
  const missed = (/** @type {any} */ block, doc = {}) => readerGap(block, doc, fields);
  const none = { message: '', alone: '' };
  // The panels name the block before `message`, so it says the gap once: "Form title — No value yet."
  const [message, alone] = [`No value yet. ${UNSEEN}`, `Form title has no value yet. ${UNSEEN}`];
  for (const fallback of [undefined, '', '  ']) {
    deepEqual(missed({ ...heading, binding: { field: 'title', fallback } }), { message, alone, kind: 'empty-binding' });
  }
  deepEqual(missed({ ...heading, binding: { field: 'title' } }, { title: '' }).message, message);
  // A field the list lacks is named as the author wrote it, and said to be gone (missing-field.js).
  deepEqual(missed({ ...action, binding: { field: 'cta', mode: 'link' } }).alone,
    `A block is filled from “cta”, which the document no longer has. ${UNSEEN}`);
  // A value or a fallback fills it, so readers see it.
  deepEqual(missed({ ...heading, binding: { field: 'title' } }, { title: 'Welcome' }), none);
  deepEqual(missed({ ...heading, binding: { field: 'title', fallback: 'Welcome' } }), none);
  // An image with no source, named in a sentence of its own by its alt or caption; with a source it shows.
  deepEqual(missed({ ...figure, src: ' ' }),
    { message: `No picture yet. ${UNSEEN}`, alone: `“A shape.” has no picture yet. ${UNSEEN}` });
  deepEqual(missed({ id: 'x', type: 'image' }).alone, `An image has no picture yet. ${UNSEEN}`);
  deepEqual(missed({ id: 'x', type: 'figure', child: { src: '/a.png' } }), none);
  for (const block of [figure, heading, paragraph, action, { id: 'x', type: 'video' }]) deepEqual(missed(block), none);
});

test('the reader state leaves those blocks out, lists them in order, and its schema still names every field', () => {
  const blocks = [heading, { ...paragraph, binding: { field: 'intro' } }, { ...figure, src: undefined }, action];
  const { section, context, gaps } = readerState({ id: 's', blocks }, [{ name: 'intro', title: 'Intro' }]);
  deepEqual(section.blocks, [heading, action]);
  deepEqual(gaps.map(({ blockId, message }) => [blockId, message]),
    [['p1', `No value yet. ${UNSEEN}`], ['img', `No picture yet. ${UNSEEN}`]]);
  equal(gaps[0].block, blocks[1], 'each gap carries its block, so a preview can name it');
  deepEqual(context.schema.fields.map(({ name }) => name), ['intro']);
  deepEqual(readerState({}).gaps, []);
});
