// The M1 page with the heading alone in row 1, columns 1–2, and the paragraph below it in columns 3–4, so
// nothing is below the heading in its own columns; the image and the action follow in columns 5–8. Every frame holds
// the same places. Polish window 81: Alt+Down on the heading closed the row it left, so the heading stayed in row 1
// and the paragraph, the image and the action moved up instead.
import { createM1Page } from '../src/model/m1-page.js';

export const BESIDE = { h1: [1, 1, 2, 3], p1: [2, 3, 3, 5], img: [3, 5, 5, 9], a1: [5, 5, 6, 9] };

export function createBesidePage() {
  const page = createM1Page();
  for (const frame of Object.values(page.layout.frames))
    frame.places = /** @type {any} */ (Object.fromEntries(Object.entries(BESIDE)
      .map(([id, area]) => [id, { area: [...area] }])));
  return page;
}

