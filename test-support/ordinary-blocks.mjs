// Blocks as authors of this editor have them: each one "+ Block" makes, a form with every kind of question filled in,
// and a link and a text named by their title inside a container. ordinary-words.json holds what readers saw of each
// before old types got their words, on every surface; `node test-support/ordinary-blocks.mjs` prints it anew.
import { readFileSync } from 'node:fs';
import { argv } from 'node:process';
import { fileURLToPath } from 'node:url';
import { instantiateTemplate, listBlockTemplates } from '../src/core/block-templates.js';
import { createM1Page } from '../src/model/m1-page.js';
import { pageOf, SURFACES } from './old-types.mjs';

const start = { section: createM1Page(), doc: {}, schema: { type: 'page', fields: [] } };
const known = new Set(start.section.blocks.map(({ id }) => id));
const made = listBlockTemplates().flatMap(({ id }) => instantiateTemplate(id, start).state.section.blocks
  .filter((block) => !known.has(block.id)).map(({ id: _, ...block }, i) => [`${id} ${i + 1}`, block]));
const LINK = 'https://example.com/a';
const questions = [{ id: 'q1', type: 'text', prompt: 'Your name' },
  { id: 'q2', type: 'yesno', prompt: 'Will you come?' },
  { id: 'q3', type: 'single', label: 'Meal', options: ['Fish', { label: 'Vegetarian', value: 'veg' }] },
  { id: 'q4', type: 'multiple', question: 'Days', options: [{ value: 'Friday' }, 'Saturday'] },
  { id: 'q5', type: 'email', prompt: 'Email', placeholder: 'you@example.com', required: true },
  { id: 'q6', type: 'number', prompt: 'Guests', value: 2 }, { id: 'q7', type: 'heading', prompt: 'Anything else?' }];

/** Drawn the same on every surface. @type {Record<string, any>} */
export const ORDINARY = { ...Object.fromEntries(made),
  'a filled form': { type: 'form', kind: 'questionnaire', title: 'Trail day', intro: 'Tell us if you can come.',
    questions, submit: { label: 'Send RSVP', href: LINK } },
  'a link by its title': { type: 'link', href: LINK, title: 'Read more' },
  'a text by its title': { type: 'text', title: 'Hello' },
  'cards with a type of their own': { type: 'cards', items: [{ type: 'feature', title: 'One', text: 'First' }] },
  'a list with typed items': { type: 'list', items: [{ type: 'item', text: 'One' }, 'Two'] } };
const inside = [{ type: 'link', href: LINK, title: 'Read more' }, { type: 'text', title: 'Hello' },
  { type: 'link', href: LINK, label: 'Open', priority: 'primary' }];
/** Email and Terminal had few words for these, and now have them all. @type {Record<string, any>} */
export const NESTED = { 'in columns': { type: 'columns', columns: [inside] },
  'in a step': { type: 'steps', steps: [{ title: 'One', blocks: inside }] },
  'in a tab': { type: 'tabs', tabs: [{ label: 'One', blocks: inside }] },
  'in a fold': { type: 'expandable', summary: 'One', blocks: inside },
  'in a card': { type: 'card', slots: { title: 'One', body: inside } } };

/** Each surface's words for each block. @returns {Record<string, Record<string, string>>} */
export const wordsNow = () => Object.fromEntries(Object.entries({ ...ORDINARY, ...NESTED }).map(([name, block]) =>
  [name, Object.fromEntries(Object.entries(SURFACES).map(([surface, draw]) => {
    try { return [surface, draw(pageOf(block))]; } catch (error) { return [surface, `stopped: ${error.message}`]; }
  }))]));
export const wordsBefore = () =>
  JSON.parse(readFileSync(new URL('./ordinary-words.json', import.meta.url), 'utf8'));

if (argv[1] === fileURLToPath(import.meta.url)) console.log(JSON.stringify(wordsNow(), null, 1));
