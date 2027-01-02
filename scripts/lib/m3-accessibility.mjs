// Read /live in AX child order, not the order Chrome happens to return its nodes. Match each spoken
// text run or image back to the block by backend DOM id. A caption belongs to its picture's block.
import { deepEqual, ok } from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { accessibility, controlNames, NEWSLETTER_LINKS } from '../../feel/checks/accessibility.mjs';
import { axProperty, headingOutline } from '../../judge/browser/ax-said.mjs';
import { instantiateTemplate } from '../../src/core/block-templates.js';
import { productBlocks } from '../../test-support/heading-anchor-page.mjs';
import { richLetterSection } from '../../test-support/rich-letter-page.mjs';
import { START_IMAGE, startPage } from './start-page.mjs';

export function corpus() {
  const letter = richLetterSection();
  // As in STRESS-1, serve local pictures and finish the open link. Explicitly mark only the captioned
  // illustration decorative for publication. The original tests the editor's missing-description warning.
  for (const block of letter.blocks) {
    if (block.type === 'image') block.src = START_IMAGE;
    if (block.id === 'pic') block.decorative = true;
    if (block.id === 'soon') block.href = '#';
  }
  const lamp = startPage();
  lamp.blocks = productBlocks();
  for (const frame of Object.values(lamp.layout.frames)) frame.places = {};
  return [startPage(), letter, lamp, rsvp()];
}

// dev-form-check's completed Form group and dev-field-name-whole's Summary binding on the same starter.
// Preserve the published paragraph as the fallback while the inspector is read-only.
export const summary = [{ name: 'summary', title: 'Summary', type: 'string' }];
export const keyOf = (blocks) => blocks.some((b) => b.type === 'form') ? 'rsvp' : blocks[0].id;

function rsvp() {
  const base = { section: startPage(), doc: {}, schema: { type: 'page', fields: [] } };
  const { section } = instantiateTemplate('form-group', base).state;
  const paragraph = section.blocks.find((b) => b.id === 'p1');
  paragraph.binding = { field: 'summary', fallback: paragraph.text };
  Object.assign(section.blocks.at(-1), {
    title: 'Trail day RSVP', intro: 'Tell us if you can come.', submit: { label: 'Send RSVP' },
    questions: [
      { id: 'q1', type: 'text', prompt: 'Your name' },
      { id: 'q2', type: 'yesno', prompt: 'Will you come?' },
      { id: 'q3', type: 'single', prompt: 'Meal', options: ['Fish', 'Vegetarian'] },
    ],
  });
  return section;
}

export function checkOutline(nodes, blocks) {
  const outline = headingOutline(nodes);
  ok(outline.ok, 'invalid heading outline ' + JSON.stringify(outline));
  deepEqual(outline.headings, blocks.filter((b) => b.type === 'heading')
    .map((b) => ({ level: b.level, text: b.heading })));
}

export async function readerOrder(tab, nodes) {
  const { root } = await tab.send('DOM.getDocument', { depth: -1 });
  const owner = new Map();
  function index(node, id) {
    const attrs = node.attributes ?? [];
    for (let i = 0; i < attrs.length; i += 2) if (attrs[i] === 'data-block') id = attrs[i + 1];
    if (node.nodeName === 'FIGURE') {
      const image = node.children.find((n) => n.nodeName === 'IMG');
      if (image) id = image.attributes[image.attributes.indexOf('data-block') + 1];
    }
    if (id) owner.set(node.backendNodeId, id);
    for (const child of node.children ?? []) index(child, id);
  }
  index(root, null);
  const byId = new Map(nodes.map((n) => [n.nodeId, n]));
  const ids = [], images = [], links = [], words = [], semantic = [];
  function visit(node) {
    const role = node.role.value, name = node.name?.value?.trim();
    if (!node.ignored && ['heading', 'link', 'image', 'StaticText'].includes(role)) {
      const id = owner.get(node.backendDOMNodeId);
      ok(id, 'unmapped ' + role + ' ' + name);
      if (ids.at(-1) !== id) ids.push(id);
      if (role === 'StaticText') words.push(name);
      if (role === 'heading') semantic.push({ id, type: role, heading: name, level: axProperty(node, 'level') });
      if (role === 'image') {
        images.push([id, name]);
        semantic.push({ id, type: role, alt: name });
      }
      if (role === 'link') {
        links.push([id, name]);
        semantic.push({ id, type: role, label: name });
      }
    }
    for (const child of node.childIds ?? []) visit(byId.get(child));
  }
  for (const node of nodes) if (!node.parentId) visit(node);
  return { ids, images, links, words, semantic };
}

export function read(file) {
  const data = JSON.parse(readFileSync(new URL('../../feel/' + file, import.meta.url), 'utf8'));
  if (data.labels) for (const { editor } of data.views) editor.controls = controlNames(data, editor);
  return data;
}

export function compact(record) {
  const data = structuredClone(record);
  data.labels = [...new Set(data.views.flatMap((v) => v.editor.controls))];
  for (const { editor } of data.views) editor.controls = editor.controls.map((label) => data.labels.indexOf(label));
  return data;
}

export const law = read('laws.json').find((entry) => entry.id === 'A11Y-1');
export const grade = (recording) => accessibility(recording, law);

// The two Welcome pages must enter both states on every fresh walk. The older captures predate those steps.
/** @param {{ validation?: number, inlineFocus?: number }} row */
export function headingEdits({ validation = NaN, inlineFocus = NaN }) {
  ok(Number.isFinite(validation) && validation >= law.threshold.text, 'missing or low Heading error contrast');
  ok(Number.isFinite(inlineFocus) && inlineFocus >= law.threshold.nonText, 'missing or low inline focus contrast');
}

// The other writer adds a row before Welcome, retaining the starter's link, image and both frame layouts.
export function newsPage() {
  const section = startPage();
  section.blocks.unshift({ type: 'eyebrow', id: 'news', text: 'News' });
  for (const frame of Object.values(section.layout.frames)) {
    const { places } = frame;
    for (const { area } of Object.values(places)) {
      area[0]++;
      area[2]++;
    }
    const [, left, , right] = places.h1.area;
    places.news = { area: [1, left, 2, right] };
  }
  return section;
}

export function saveReadings(editor, news) {
  const names = ['saving', 'locked', 'retry', 'refused', 'warning', 'levelError', 'option'];
  const entries = names.map(key => [key, editor[key]]);
  entries.push(['eyebrow', news?.eyebrow]);
  return entries.map(([key, value]) => {
    // What is off while it saves may stand at 4.5:1 (docs/decisions/0015).
    const least = key === 'locked' ? 4.5 : law.threshold.text;
    ok(Number.isFinite(value) && value >= least && value <= 21, key + ' contrast missing or low');
    return key + ' ' + value.toFixed(2);
  }).join(', ');
}

/** What one surface of one view came to, for the test's own report. @param {any} row */
export const tally = ({ samples, operated, text, boundary, focus, validation, inlineFocus }) => `${samples} text runs, `
  + `${operated.length} controls operated, text ${text}, boundary ${boundary}, focus ${focus}`
  + (inlineFocus ? `, error ${validation}, inline focus ${inlineFocus}` : '');

// Fresh walks include the links back to the top of the message. The lamp has no placed width sliders.
export function walkReadings(key, row) {
  const expected = key === 'head'
    ? NEWSLETTER_LINKS
    : key === 'h1' || key === 'rsvp' ? ['Return to the top'] : [];
  deepEqual(row.mailPixels?.map(link => link.label), expected, 'email pixel samples');
  deepEqual(row.mailLinks, expected, 'email link order');
  const history = row.history ?? {};
  if (key !== 'p-title' || row.sliders) {
    deepEqual(Object.keys(history), ['Undo', 'Redo'], 'keyboard history readings');
  }
  return 'Enter ' + JSON.stringify(history) + ', email link pixels ' + JSON.stringify(row.mailPixels);
}
