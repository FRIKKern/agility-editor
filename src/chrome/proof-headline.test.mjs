import { deepEqual, equal, doesNotMatch } from 'node:assert/strict';
import { test } from 'node:test';
import { createM1Page } from '../model/m1-page.js';
import {
  blockedLayoutLine, CLEAN, CLEAN_WITH_GAPS, cleanHeadline, goneFields, layoutLine, losesMainHeading, publishNote,
} from './proof-headline.js';

const TITLE = [{ name: 'title', title: 'Page title', type: 'string' }];
const heading = (id, level, more = {}) => ({ type: 'heading', id, level, heading: id, ...more });

test('a clean layout reads clean only while readers keep the page\'s main heading', () => {
  const { blocks } = createM1Page();
  equal(cleanHeadline(blocks, [], 0), CLEAN);
  const unbound = blocks.map((block) => block.id === 'h1' ? { ...block, binding: { field: 'title' } } : block);
  equal(cleanHeadline(unbound, TITLE, 1), CLEAN_WITH_GAPS, 'the only H1 bound to a new, empty field');
  const fallback = unbound.map((block) => block.binding ? { ...block, binding: { field: 'title', fallback: 'Hi' } }
    : block);
  equal(cleanHeadline(fallback, TITLE, 0), CLEAN, 'a fallback fills the heading');
  const blank = blocks.map((block) => block.id === 'h1' ? { ...block, heading: '  ' } : block);
  equal(cleanHeadline(blank, [], 1), CLEAN_WITH_GAPS, 'a heading with no words');
});

test('the main heading is the draft\'s top heading level; any heading left there keeps it', () => {
  const lost = { binding: { field: 'title' } };
  deepEqual([
    losesMainHeading([heading('a', 1, lost), heading('b', 1)], TITLE),
    losesMainHeading([heading('a', 1, lost), heading('b', 1, lost), heading('c', 2)], TITLE),
    losesMainHeading([heading('a', 2, lost), heading('b', 3)], TITLE),
    losesMainHeading([heading('a', 1), heading('b', 2, lost)], TITLE),
    losesMainHeading([{ type: 'paragraph', id: 'p', text: 'Words' }], []),
    losesMainHeading([], []),
  ], [false, true, true, false, false, false]);
});

test('other gaps stay in the layout line, and an empty page is clean with gaps', () => {
  const blocks = [heading('a', 1), { type: 'figure', id: 'img' }, { type: 'video', id: 'v' }];
  equal(cleanHeadline(blocks, [], 2), CLEAN, 'an image with no picture and a video keep the heading');
  equal(cleanHeadline([{ type: 'paragraph', id: 'p', text: ' ' }], [], 1), CLEAN_WITH_GAPS);
  equal(cleanHeadline([], [], 0), CLEAN);
});

test('the layout line parses at every count', () => {
  deepEqual([0, 1, 2].map((count) => layoutLine(count)), [
    'The live page matches the canvas at all 5 widths.',
    'The live page matches the canvas at all 5 widths. 1 block is left out until it is filled, so it wasn’t measured.',
    'The live page matches the canvas at all 5 widths. '
      + '2 blocks are left out until they are filled, so they weren’t measured.',
  ]);
});

test('a blocked proof says what it measured in plain words, never "parity", and never that the layout holds', () => {
  const lines = [blockedLayoutLine(5, 0, 1280), blockedLayoutLine(5, 0.4, 1280), blockedLayoutLine(5, 2.5, 390),
    blockedLayoutLine(3, 0, 1280), blockedLayoutLine(5, 1, 768, true)];
  deepEqual(lines, [
    'The live page matches the canvas at all 5 widths.',
    'The live page matches the canvas at all 5 widths. Largest shift 0.4px (limit 1px).',
    'Layout shifts 2.5px at 390px wide (limit 1px).', 'Layout measured at only 3 of 5 widths.',
    'Layout shifts 1px at 768px wide (limit 1px).']);
  // its issues may be layout ones, such as an overlap
  for (const line of lines) doesNotMatch(line, /holds/);
  equal(lines[0], layoutLine(0), 'a clean proof says the same measurement in the same words');
});

test('the publish note says who publishes in plain words, and never says something was sent', () => {
  const note = publishNote();
  equal(note, 'This version of the page passed Check page and is ready to publish. '
    + 'Your site publishes it; this local copy of the editor doesn’t, so nothing was sent.');
  doesNotMatch(note.replace('nothing was sent', ''), /\bsent\b/);
  doesNotMatch(note, /\b(revision|proof|judge|embeds?|dev server)\b/i);
});

test('with problems on Web, starter words or gaps, the publish note counts them and never calls the page ready', () => {
  // None of them block a publish request, so the note says what is there instead of "passed".
  for (const [note, words] of /** @type {const} */ ([[publishNote(1), '1 problem on Web. It doesn’t'],
    [publishNote(2), '2 problems on Web. They don’t'],
    [publishNote(0, { starters: 13, unseen: 3 }),
      '13 blocks with starter words and 3 blocks readers won’t see. They don’t'],
    [publishNote(1, { starters: 2, links: true, unseen: 1 }),
      '1 problem on Web, 2 blocks with starter words or links and 1 block readers won’t see. They don’t'],
    [publishNote(0, { unseen: 1 }), '1 block readers won’t see. It doesn’t']])) {
    equal(note, `Checked: ${words} block publishing. `
      + 'Your site publishes it; this local copy of the editor doesn’t, so nothing was sent.');
    doesNotMatch(note, /passed|ready/);
  }
  equal(publishNote(0, {}), publishNote());
});

test('the Proof words use curly apostrophes only, never a straight one beside a curly one', () => {
  const words = [layoutLine(1), layoutLine(2), publishNote(), publishNote(1), publishNote(2)];
  deepEqual(words.filter((text) => text.includes("'")), []);
});

test('a block filled from a field the document no longer has reads with gaps, and the layout line names it', () => {
  const { blocks } = createM1Page();
  const gone = blocks.map((block) => block.id === 'p1' ? { ...block, binding: { field: 'intro' } } : block);
  deepEqual(goneFields(gone, []), ['intro']);
  equal(cleanHeadline(gone, [], 1), CLEAN_WITH_GAPS, 'it warns: Publish request stays, as for an empty field');
  deepEqual(goneFields(gone, [{ name: 'intro', title: 'Intro' }]), [], 'a listed field is only empty');
  deepEqual(goneFields(gone), [], 'a host with no list has nothing missing');
  const kept = gone.map((block) => block.id === 'p1'
    ? { ...block, binding: { field: 'intro', fallback: 'Hi' } } : block);
  deepEqual(goneFields(kept, []), [], 'a fallback readers see leaves nothing out');
  const line = 'The live page matches the canvas at all 5 widths.';
  equal(layoutLine(0, ['intro']),
    `${line} 1 block is filled from “intro”, which the document no longer has, so it wasn’t measured.`);
  equal(layoutLine(1, ['intro', 'intro', 'outro']), `${line} 1 block is left out until it is filled, so it wasn’t `
    + 'measured. 3 blocks are filled from “intro” and “outro”, which the document no longer has, so they weren’t '
    + 'measured.');
});
