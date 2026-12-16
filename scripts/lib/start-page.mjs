// The starting page the dev server opens with: the canonical M1 section (src/model/m1-page.js), whose figure the
// server ships as a real image at START_IMAGE rather than inside the page. Web, /live and the Terminal draw it either
// way; an email can only show an image it can fetch, so Email shows it once "Load images" is on (alt text before).
// The bytes are the model's own, decoded once: there is one picture, not a copy to keep in step.
import { createM1Page } from '../../src/model/m1-page.js';

export const START_IMAGE = '/media/start-shape.png';
const DATA = /^data:(image\/png);base64,([a-z\d+/]+={0,2})$/i;

/** The starting section, its figure pointing at START_IMAGE. */
export function startPage() {
  const section = createM1Page();
  const figure = section.blocks.find((block) => block.type === 'figure');
  figure.src = START_IMAGE;
  // Without an explicit block label, the canvas names the heading by its words and the image by its alt text.
  delete figure.label;
  delete section.blocks.find((block) => block.type === 'heading').label;
  // A bare # reads as the top of the page; the section's own id (#s1) means the same but says nothing to an author.
  section.blocks.find((block) => block.type === 'action').href = '#';
  return section;
}

/** The starting image the server sends at START_IMAGE: its media type and bytes. */
export function startImage() {
  const figure = createM1Page().blocks.find((block) => block.type === 'figure');
  const [, type, base64] = DATA.exec(String(figure.src)) ?? [];
  if (!type) throw new TypeError('the starting figure is no longer an embedded PNG');
  return { type, body: Buffer.from(base64, 'base64') };
}

export { vikja } from './vikja.mjs';
