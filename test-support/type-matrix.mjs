// Exercise the native fields of every registered kind. An unclassified contract is a failure.
// The count is the number of distinct authored runs expected in that block, including nested runs.
import { equal, ok } from 'node:assert/strict';
import { START_IMAGE, startPage } from '../scripts/lib/start-page.mjs';
import { TYPE_CONTRACTS } from '../src/model/type-contracts.js';
import { readerDocuments } from './reader-documents.mjs';

export const kinds = Object.keys(TYPE_CONTRACTS);
export const ordinary = readerDocuments()[2].blocks[1].text;
export const narrow = 'il'.repeat(160);

/** @returns {[object, number]} */
function fixture(type, text) {
  const nested = [{ type: 'paragraph', id: type + '-child', text }];
  const picture = { src: START_IMAGE, alt: 'Circle', caption: text };
  switch (type) {
    case 'action':
    case 'link':
    case 'button': return [{ label: text, href: '/guide' }, 1];
    case 'heading': return [{ heading: text, level: 2 }, 1];
    case 'callout': return [{ title: text, text }, 2];
    case 'card': return [{ slots: { title: text, body: text } }, 2];
    case 'cards': return [{ items: [{ title: text, text }] }, 2];
    case 'code': return [{ code: text }, 1];
    case 'columns': return [{ columns: [{ blocks: nested }] }, 1];
    case 'embed': return [{ title: text, caption: text }, 2];
    case 'expandable': return [{ summary: text, open: true, blocks: nested }, 2];
    case 'figure':
    case 'image': return [picture, 1];
    case 'form': return [{ title: text, intro: text, questions: [{ label: text, value: text }], submit: text }, 5];
    case 'gallery': return [{ items: [picture], caption: text }, 2];
    case 'list': return [{ items: [{ text, children: [{ type: 'list', items: [text] }] }] }, 2];
    case 'media': return [{ caption: text }, 1];
    case 'quote': return [{ text, attribution: text }, 2];
    case 'rich-text': return [{ content: [{ type: 'text', value: text }] }, 1];
    case 'steps': return [{ steps: [{ title: text, text, blocks: nested }] }, 3];
    case 'table': return [{ columns: [{ header: text }], rows: [[text]] }, 2];
    case 'tabs': return [{ tabs: [{ label: text, blocks: nested }] }, 2];
    case 'toc': return [{ items: [{ text, anchor: 'guide' }] }, 1];
    case 'eyebrow':
    case 'hero':
    case 'paragraph':
    case 'pullquote':
    case 'text': return [{ text }, 1];
    case 'divider': return [{}, 0];
    case 'video': return [{ src: '/film.mp4' }, 0];
    default: throw new Error('Missing TYPE-1 case for ' + type);
  }
}

export function matrix(text) {
  ok(kinds.length > 0);
  const section = startPage(), expected = {};
  section.id = 'matrix';
  section.blocks = kinds.map((type) => {
    const [fields, count] = fixture(type, text);
    expected[type] = count;
    return { type, id: 'kind-' + type, ...fields };
  });
  for (const frame of Object.values(section.layout.frames)) frame.places = {};
  equal(Object.keys(expected).length, kinds.length);
  return { section, expected };
}

// This runs inside Chrome. Count visible characters by actual line position. Compare x from the
// page edge, including its gutter. Measure y inside each block since the editor adds row handles.
/** @param {Window & typeof globalThis} view */
export function measureKinds(view, text, kinds) {
  const { document } = view;
  const clusters = new Intl.Segmenter('und', { granularity: 'grapheme' });
  const grid = document.querySelector('[data-section="matrix"]');
  const left = (grid.closest('main[data-live]') ?? grid).getBoundingClientRect().left;
  // Catalog labels fold whitespace. Compare their painted text, retaining the original
  // string in blocks (such as paragraphs) that preserve thin and hair spaces.
  const folded = text.replace(/\s+/gu, ' ');
  const out = {};
  for (const [index, type] of kinds.entries()) {
    const id = 'kind-' + type;
    const cell = grid.children[index];
    const mark = cell.getAttribute('data-block-id') ?? cell.querySelector('[data-block]')?.getAttribute('data-block')
      ?? cell.getAttribute('data-block');
    if (mark !== id && !(type === 'video' && !cell.textContent.trim())) throw new Error(id + ' missing: ' + mark);
    if (type === 'divider' && !cell.querySelector('hr')) throw new Error('divider missing');
    const block = cell.matches('[data-block]') ? cell : cell.firstElementChild;
    const origin = block?.getBoundingClientRect();
    const walker = document.createTreeWalker(cell, view.NodeFilter.SHOW_TEXT);
    const runs = [];
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.textContent.includes(text) && !node.textContent.includes(folded)) continue;
      const parent = node.parentElement;
      if (!parent.checkVisibility({ visibilityProperty: true, opacityProperty: true })) throw new Error(id + ' hidden');
      const css = view.getComputedStyle(parent);
      const box = css.display === 'inline' ? parent.parentElement : parent;
      const style = view.getComputedStyle(box);
      const transform = css.textTransform;
      if (transform !== 'uppercase' && transform !== 'none') throw new Error('unmeasured transform ' + transform);
      const rect = box.getBoundingClientRect();
      const range = document.createRange(), counts = new Map();
      for (const { index, segment } of clusters.segment(node.textContent)) {
        range.setStart(node, index);
        range.setEnd(node, index + segment.length);
        const r = range.getBoundingClientRect();
        if (!r.width || /^[\u200b-\u200d\ufeff]+$/u.test(segment)) continue;
        const visible = transform === 'uppercase' ? [...clusters.segment(segment.toUpperCase())].length : 1;
        counts.set(r.top, (counts.get(r.top) ?? 0) + visible);
      }
      const lengths = [...counts.values()], full = lengths.slice(0, -1).sort((a, b) => a - b);
      const cap = box.style.maxInlineSize;
      const sameFont = css.fontSize === style.fontSize && css.fontWeight === style.fontWeight
        && css.fontFamily === style.fontFamily && css.fontStyle === style.fontStyle;
      const font = [css.fontSize, css.fontWeight, css.fontStyle, transform].join('/');
      runs.push({ cap, sameFont, font, words: node.textContent,
        longest: Math.max(...lengths), median: full[Math.floor(full.length / 2)],
        box: [rect.x - left, rect.y - origin.y, rect.width, rect.height], tag: box.localName });
    }
    out[type] = runs;
  }
  return out;
}
