// Check the standalone artifact outside the preview frame, with no editor styles or inherited custom properties.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { buildSurfaceExport } from '../src/core/surface-export.js';
import { createM1Page } from '../src/model/m1-page.js';
import { startPage } from '../scripts/lib/start-page.mjs';

export function cardPage() {
  const page = startPage();
  page.blocks = [
    { id: 'h1', type: 'heading', heading: 'News', level: 1 },
    { id: 'note', type: 'callout', title: 'Note', text: 'Doors open at noon.' },
    { id: 'stat', type: 'callout', tone: 'metric', title: '42', text: 'Seats left' },
  ];
  for (const frame of Object.values(page.layout.frames)) frame.places = {};
  return page;
}

/** @type {(number | 'light')[]} */
export const papers = [10, 16, 41, 'light'];

// Simulate clients that honour the dark media query but discard unsupported light-dark() declarations.
export const plainColours = html => html.replace(/(?:background-color|color): light-dark\([^)]*\);/g, '');

export function exportedCards(shade) {
  const page = cardPage();
  page.blocks.push(createM1Page().blocks[2], { id: 'q', type: 'quote', text: 'Doors open.', attribution: 'Editor' });
  const { email } = buildSurfaceExport(page, {
    emailTheme: shade === 'light' ? { ink: [10, 10, 10], paper: [253, 252, 251] }
      : { ink: [240, 240, 240], paper: [shade, shade, shade] },
  });
  ok(email.html && email.compatibility?.ok, 'compatible standalone Email');
  return email.html;
}

async function readPaint(evaluate, html) {
  return evaluate(`(async () => {
    const frame = document.createElement('iframe');
    frame.srcdoc = ${JSON.stringify(html)};
    const ready = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
    document.body.append(frame);
    try {
      await ready;
      const doc = frame.contentDocument, view = frame.contentWindow;
      const css = el => view.getComputedStyle(el);
      const table = css(doc.querySelector('body > table'));
      return { dark: view.matchMedia('(prefers-color-scheme: dark)').matches,
        paper: table.backgroundColor, ink: table.color, bodyPaper: css(doc.body).backgroundColor,
        credits: [...doc.querySelectorAll('img + p, td[data-block-type=quote] > p + p')].map(el => css(el).color),
        cards: [...doc.querySelectorAll('td[data-block-type=callout]')].map(cell => ({
          id: cell.dataset.blockId, fill: css(cell).backgroundColor,
          inks: [...cell.querySelectorAll('strong, p:last-child')].map(el => css(el).color),
        })) };
    } finally { frame.remove(); }
  })()`);
}

export async function checkExportedCards(evaluate, theme, contrast) {
  for (const shade of papers) {
    const html = exportedCards(shade);
    const { dark, paper, ink, bodyPaper, cards, credits } = await readPaint(evaluate, html);
    equal(dark, theme === 'dark');
    equal(paper, bodyPaper, 'no seam at the edge of the article');
    equal(credits.length, 2, 'picture caption and quote attribution');
    for (const credit of credits) ok(contrast(credit, paper) >= 7, `credit ${credit} on ${paper}`);
    if (dark) {
      equal(paper, shade === 'light' ? 'rgb(253, 252, 251)' : `rgb(${shade}, ${shade}, ${shade})`);
      equal(ink, shade === 'light' ? 'rgb(10, 10, 10)' : 'rgb(240, 240, 240)');
      const plain = await readPaint(evaluate, plainColours(html));
      equal(plain.paper, paper);
      deepEqual(plain.credits, [ink, ink], 'both credits follow the theme without light-dark()');
      for (const credit of plain.credits) ok(contrast(credit, plain.paper) >= 7, 'plain fallback on ' + plain.paper);
    }
    deepEqual(cards.map(card => card.id), ['note', 'stat']);
    for (const { id, fill, inks } of cards) {
      const label = `exported ${id} in ${theme} on ${paper}`;
      ok(fill.startsWith('rgb(') && contrast(fill, paper) >= 1.08, label + ' tint ' + fill);
      equal(inks.length, 2, label);
      for (const ink of inks) ok(contrast(ink, fill) >= 7, label + ' ink ' + ink + ' on ' + fill);
    }
  }
}
