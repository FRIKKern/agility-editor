// A Quote reads as a quote, not one more paragraph, on Web (the canvas and /live), Email and Terminal: its words set
// in from a rule and slanted, its attribution under them after the same dash on every surface. With no attribution
// (its empty state) the quote keeps its rule and draws no dash line.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { mailCopyIn } from '../test-support/mail-frame.mjs';
import { BACKDROP, contrast, lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const [WORDS, BY, ALONE] = ['Good tools stay out of the way.', 'A designer', 'Words that stand alone.'];
const CAPTURES = process.env.AGILITY_QUOTE_LOOK_CAPTURES;
const BLOCKS = [
  { id: 'p1', type: 'paragraph', text: 'A plain paragraph sits above the quotes.', wide: [1, 2, 3, 14],
    compact: [1, 1, 3, 9] },
  { id: 'q1', type: 'quote', text: WORDS, attribution: BY, wide: [3, 2, 6, 14], compact: [3, 1, 7, 9] },
  { id: 'q2', type: 'quote', text: ALONE, attribution: '', wide: [6, 2, 8, 14], compact: [7, 1, 9, 9] },
];

/** A quote as computed look: its tag, rule, indent, slant and attribution, and whether it sits inside its block. */
const quoteRead = (selector) => `(() => {
  const quote = ${query(selector)};
  if (!quote) return null;
  const style = getComputedStyle(quote), words = quote.querySelector('p'), by = quote.querySelector('footer');
  const rect = quote.getBoundingClientRect(), box = quote.parentElement.getBoundingClientRect();
  return { tag: quote.localName, rule: style.borderInlineStartWidth, ruleStyle: style.borderInlineStartStyle,
    ruleColour: style.borderInlineStartColor, backdrop: (${BACKDROP})(quote), indent: style.paddingInlineStart,
    slant: getComputedStyle(words).fontStyle, words: words.textContent, by: by?.textContent ?? null,
    byColour: by ? getComputedStyle(by).color : null, byStyle: by ? getComputedStyle(by).fontStyle : null,
    fits: rect.left >= box.left && rect.right <= box.right + 0.5 };
})()`;

/** The email's quote cells: rule, indent, slant and lines, from a same-origin copy of the frame's document. */
const emailRead = `(async () => {
  const doc = await ${mailCopyIn()};
  const read = (id) => {
    const cell = doc?.querySelector('td[data-block-id="' + id + '"]');
    if (!cell) return null;
    const style = doc.defaultView.getComputedStyle(cell), lines = [...cell.querySelectorAll('p')];
    return { rule: style.borderLeftWidth, followsText: style.borderLeftColor === style.color,
      indent: style.paddingLeft, slant: doc.defaultView.getComputedStyle(lines[0]).fontStyle,
      lines: lines.map((line) => line.textContent) };
  };
  const [said, alone] = ['q1', 'q2'].map((id) => doc?.querySelector('td[data-block-id="' + id + '"]'));
  const gap = alone && said && alone.getBoundingClientRect().top - said.getBoundingClientRect().bottom;
  return doc && { with: read('q1'), without: read('q2'), gap };
})()`;

test('a quote reads as a quote on Web, /live, Email and Terminal, light and dark, at 390 and 1280',
  { timeout: 180000, skip: !findChrome() }, async (t) => {
    const look = await lookTab(t, BLOCKS, CAPTURES);
    const { evaluate, view, open, capture, choose, pick } = look;
    const results = [];
    for (const width of [390, 1280]) {
      for (const theme of ['light', 'dark']) {
        await view(width, theme);
        const label = `${width}-${theme}`;
        await open('/', "document.querySelector('bp-agility')?.readOnly === false", theme);
        const canvas = [await evaluate(quoteRead('[data-block-id=q1] > blockquote')),
          await evaluate(quoteRead('[data-block-id=q2] > blockquote'))];
        await capture(`quote-canvas-${label}`, '[data-block-id=q1]');
        await capture(`quote-canvas-empty-${label}`, '[data-block-id=q2]');
        await choose('email');
        const email = {};
        for (const mode of ['desktop', 'mobile']) {
          await pick('Email width', mode);
          for (const dark of ['off', 'on']) {
            await pick('Dark-mode checks', dark);
            email[`${mode}-${dark}`] = await until(() => evaluate(emailRead), (read) => read?.with && read?.without);
            await capture(`quote-email-${label}-${mode}-dark-${dark}`, '#mail-preview [data-slot=agility-mail-stage]');
          }
        }
        await pick('Email width', 'desktop');
        await pick('Dark-mode checks', 'off');
        await choose('tui');
        const terminal = await until(() => evaluate(`${query('#tui-preview pre')}?.textContent ?? ''`),
          (text) => text.includes('▎'));
        await capture(`quote-terminal-${label}`, '#tui-preview pre');
        await choose('web');
        await open('/live', `!!${query('[data-block=q1]')}`, theme);
        const live = [await evaluate(quoteRead('[data-block=q1]')), await evaluate(quoteRead('[data-block=q2]'))];
        await capture(`quote-live-${label}`, '[data-block=q1]');
        await capture(`quote-live-empty-${label}`, '[data-block=q2]');
        results.push({ label, canvas, live, email, terminal });
      }
    }

    for (const { label, canvas, live, email, terminal } of results) {
      // The canvas sits on the editor's own ground, so only the quotes themselves are compared.
      const own = ({ backdrop: _, ...quote }) => quote;
      deepEqual(canvas.map(own), live.map(own), `${label}: the canvas and /live draw the same quotes`);
      const [said, alone] = canvas;
      deepEqual({ ...said, ruleColour: undefined, backdrop: undefined, byColour: undefined }, {
        tag: 'blockquote', rule: '4px', ruleStyle: 'solid', ruleColour: undefined, backdrop: undefined,
        indent: '16px', slant: 'italic', words: WORDS, by: `— ${BY}`, byColour: undefined, byStyle: 'normal',
        fits: true }, `${label}: the quote with its attribution`);
      const by = contrast(said.byColour, said.backdrop);
      ok(by >= 7, `${label}: the attribution meets AAA (${by.toFixed(2)}:1)`);
      const edge = contrast(said.ruleColour, said.backdrop);
      ok(edge >= 3, `${label}: the rule stands off the page (${edge.toFixed(2)}:1)`);
      deepEqual([alone.rule, alone.indent, alone.slant, alone.words, alone.by], ['4px', '16px', 'italic', ALONE, null],
        `${label}: the quote with no attribution keeps its rule and draws no dash line`);
      for (const [mode, read] of Object.entries(email)) {
        ok(read.gap >= 12, `${label} ${mode}: two quotes in a row keep their rules apart (${read.gap}px)`);
        const cell = { rule: '4px', followsText: true, indent: '16px', slant: 'italic' };
        deepEqual(read.with, { ...cell, lines: [WORDS, `— ${BY}`] }, `${label} ${mode}: the email quote`);
        deepEqual(read.without, { ...cell, lines: [ALONE] }, `${label} ${mode}: the email quote, no attribution`);
      }
      // Each word row and the row between text and attribution lead with the quote's rule; at 390 the words may wrap.
      const rows = terminal.split('\n').map((line) => line.slice(4, -2).trimEnd()).filter((row) => row[0] === '▎');
      ok(rows.includes('▎') && rows.every((row) => row === '▎' || row.startsWith('▎ ')), `${label}: ${rows}`);
      equal(rows.filter((row) => row !== '▎').map((row) => row.slice(2)).join(' '), `${WORDS} — ${BY} ${ALONE}`,
        `${label}: the terminal panes`);
    }
  });
