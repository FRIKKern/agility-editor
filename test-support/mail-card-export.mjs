// Check the standalone artifact outside the preview frame, with no editor styles or inherited custom properties.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { buildSurfaceExport } from '../src/core/surface-export.js';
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

export function exportedCards(shade) {
  const { email } = buildSurfaceExport(cardPage(), {
    emailTheme: { ink: [240, 240, 240], paper: [shade, shade, shade] },
  });
  ok(email.html && email.compatibility?.ok, 'compatible standalone Email');
  return email.html;
}

export async function checkExportedCards(evaluate, theme, contrast) {
  for (const shade of [10, 16, 41]) {
    const { dark, paper, ink, bodyPaper, cards } = await evaluate(`(async () => {
      const frame = document.createElement('iframe');
      frame.srcdoc = ${JSON.stringify(exportedCards(shade))};
      const ready = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
      document.body.append(frame);
      try {
        await ready;
        const doc = frame.contentDocument, view = frame.contentWindow;
        const css = el => view.getComputedStyle(el);
        const table = css(doc.querySelector('body > table'));
        return { dark: view.matchMedia('(prefers-color-scheme: dark)').matches,
          paper: table.backgroundColor, ink: table.color, bodyPaper: css(doc.body).backgroundColor,
          cards: [...doc.querySelectorAll('td[data-block-type=callout]')].map(cell => ({
            id: cell.dataset.blockId, fill: css(cell).backgroundColor,
            inks: [...cell.querySelectorAll('strong, p:last-child')].map(el => css(el).color),
          })) };
      } finally { frame.remove(); }
    })()`);
    equal(dark, theme === 'dark');
    equal(paper, bodyPaper, 'no seam at the edge of the article');
    if (dark) {
      equal(paper, `rgb(${shade}, ${shade}, ${shade})`);
      equal(ink, 'rgb(240, 240, 240)');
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
