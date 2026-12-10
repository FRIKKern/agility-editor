// A form in the Terminal preview (decision 0008, Stage 1): a terminal cannot fill in a Web form, so its pane lists
// what the form asks, one row per question (`label: [ value ]`, a dash when nothing is filled in), then its submit
// label and safe destination. An empty form gives a plain prompt to open the page.
import { formWords } from '../model/form-words.js';
import { CONTROLS } from './tui-cells.js';

/**
 * A form pane's detail paragraphs, or null for any other block: its intro, its field rows (one paragraph whose
 * rows are separated by `\n`, each wrapped on its own) and its submit row. Pass the block as the surface shows it.
 * @param {unknown} block @returns {string[] | null}
 */
export function formDetail(block) {
  const form = formWords(block);
  if (!form) return null;
  const { intro, fields, submit, href } = form;
  if (!fields.length) return [intro, 'Open the page to fill in this form.'].filter(Boolean);
  // The pane cannot show format characters visibly or round-trip whitespace through wrapping and padding.
  const shown = CONTROLS.test(href) || /[\s\p{Cf}]/u.test(href) ? '' : href;
  return [intro, fields.map(({ label, value }) => `${label}${/[?:]$/.test(label) ? '' : ':'} [ ${value} ]`).join('\n'),
    `[ ${submit} ]${shown ? ` → ${shown}` : ''}`].filter(Boolean);
}

export const FORM_DIFFERENCE = 'The form is shown as text. Open the page to fill it in.';
