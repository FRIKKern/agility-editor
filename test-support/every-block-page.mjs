// A page with every block an author can add: the starting page, each "+ Block" template, and each other block type,
// including bare ones with no words of their own, to exercise editor labels and empty live content. Every id is distinct
// from any words on the page, so a test can say no surface shows one.
import { instantiateTemplate, listBlockTemplates } from '../src/core/block-templates.js';
import { createM1Page } from '../src/model/m1-page.js';

/** Blocks of every other type, and bare blocks whose surfaces must name them without words. */
const EXTRA = [
  { id: 'xq-quote', type: 'quote', text: 'Good tools stay out of the way.', attribution: 'A designer' },
  { id: 'xq-image', type: 'image', src: '/favicon.svg', alt: 'A small mark' },
  { id: 'xq-button', type: 'button', label: 'Sign up', href: '/join' },
  { id: 'xq-link', type: 'link', label: 'Read more', href: '/more' },
  { id: 'xq-list', type: 'list', items: ['First step', 'Second step'] },
  { id: 'xq-cards', type: 'cards', items: [{ title: 'One card', text: 'Card words.' }] },
  { id: 'xq-divider', type: 'divider' },
  { id: 'xq-video', type: 'video', src: 'https://example.test/clip.mp4' },
  { id: 'xq-bare-paragraph', type: 'paragraph' },
  { id: 'xq-bare-heading', type: 'heading', level: 2 },
  { id: 'xq-bare-callout', type: 'callout' },
  { id: 'xq-bare-quote', type: 'quote' },
  { id: 'xq-bare-figure', type: 'figure' },
  { id: 'xq-bare-action', type: 'action', href: '/go' },
  { id: 'xq-bare-custom', type: 'custom' },
  { id: 'xq-bare-list', type: 'list', items: [] },
  { id: 'xq-bare-cards', type: 'cards', items: [] },
];

/** @returns {{ section: any, fields: any[], doc: Record<string, unknown>, ids: string[] }} */
export function everyBlockPage() {
  let state = { section: createM1Page(), doc: {}, schema: { type: 'page', fields: [] } };
  for (const { id } of listBlockTemplates()) state = instantiateTemplate(id, state, { frame: 'wide' }).state;
  const section = { ...state.section, blocks: [...state.section.blocks, ...structuredClone(EXTRA)] };
  return { section, fields: state.schema.fields, doc: state.doc, ids: section.blocks.map(({ id }) => id) };
}

/**
 * The block ids that `text` shows as a word of their own (not as part of a longer name such as a field key).
 * @param {string} text @param {readonly string[]} ids
 */
export function shownIds(text, ids) {
  const escape = (/** @type {string} */ id) => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return ids.filter((id) => new RegExp(`(?:^|[^\\w-])${escape(id)}(?:[^\\w-]|$)`, 'u').test(text));
}
