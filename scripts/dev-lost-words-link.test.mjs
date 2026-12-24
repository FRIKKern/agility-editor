// In Chrome, at 390 px: a long link among lost words is read to its end, and so are the words after it. It breaks
// where the window ends; ordinary words still break only between words. From "Edit paragraph" and from the panel.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { freePort } from '../test-support/chrome-env.mjs';
import { field } from '../test-support/details.mjs';
import { EDITOR } from '../test-support/dev-editor-tab.mjs';
import { author, ONE, TITLE, TWO } from '../test-support/text-owner-author.mjs';
import { findChrome, startTestChrome } from './lib/chrome.mjs';

const LINK = 'files.example.org/lamp-in-the-window.jpg?expires=1798100000&signature='
  + '9f2c4b7e1a5d8036c9e4f7a2b1d6083e5c7f9a1b3d5e7089a2c4e6f80b1d3f57&key=1';
const HREF = '[data-slot=agility-block-inspector] [data-block-type]:not([hidden]) [name=href]';
const PLAIN = 'It was bought in Bergen by my grandmother in the spring of the year she moved, and it has stood in this '
  + 'window ever since, lit every evening at six';
/** The sentence as it is drawn, its box, and its lines, read letter by letter. A drawn short form is no text to
 * measure, so it stands in its own element for that moment, and nothing else runs meanwhile. */
const READ = `(() => {
  const at = [...document.querySelectorAll('[data-slot=agility-said-line] [data-words]')]
    .find((each) => each.checkVisibility() && each.textContent);
  if (!at) return null;
  const r = at.getBoundingClientRect(), drawn = at.dataset.said ?? at.textContent, was = [...at.childNodes];
  const said = at.getAttribute('data-said'), text = document.createTextNode(drawn), lines = [];
  at.removeAttribute('data-said');
  at.replaceChildren(text);
  const same = Math.abs(at.getBoundingClientRect().height - r.height) < 1, range = document.createRange();
  for (let i = 0, y = -1e4; i < drawn.length; i++) {
    range.setStart(text, i);
    range.setEnd(text, i + 1);
    const box = [...range.getClientRects()].find(({ width }) => width > 0);
    if (box && box.top > y + 8) { lines.push(''); y = box.top; }
    lines[Math.max(0, lines.length - 1)] = (lines.at(-1) ?? '') + drawn[i];
  }
  at.replaceChildren(...was);
  if (said !== null) at.setAttribute('data-said', said);
  return { drawn, lines, same, inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
    && at.scrollWidth <= at.clientWidth + 1, box: [r.left, r.top, r.right, r.bottom].map(Math.round) }; })()`;

for (const [from, words] of /** @type {const} */ ([['form', ` It is on https://${LINK} and it is lit at six.`],
  ['panel', `htps://${LINK}`], ['form', ` ${PLAIN}`]])) {
  const link = words.includes(LINK);
  test(`390 px, ${link ? 'a long link' : 'ordinary words'} from the ${from}: read to the end`,
    { skip: !findChrome(), timeout: 120000 }, async (t) => {
      const port = await freePort();
      assert.ok(await startTestChrome(t, port), 'the test owns Chrome');
      const a = await author(port, 'page', { width: 390, blocks: [
        { id: 'h1', type: 'heading', level: 1, heading: TITLE }, { id: 'p1', type: 'paragraph', text: ONE },
        { id: 'p2', type: 'paragraph', text: TWO },
        { id: 'go', type: 'action', label: 'Read on', href: 'https://example.org/' }] });
      try {
        if (from === 'form') await a.openForm('p1');
        else {
          await a.evaluate(`${EDITOR}.focusBlock('go')`);
          await field(a, HREF);
          await a.evaluate(`document.activeElement.select()`);
        }
        await a.type(words, 15);
        if (from === 'panel') await a.evaluate(`document.activeElement.blur()`);
        await a.evaluate(`${EDITOR}.apply({ op: 'remove-block', id: '${from === 'form' ? 'p1' : 'go'}' }, 'Deleted')`);
        await a.react(400);
        const seen = await a.evaluate(READ);
        t.diagnostic(JSON.stringify(seen));
        const dir = process.env.AGILITY_EVIDENCE_DIR;
        if (dir) {
          const { writeFile } = await import('node:fs/promises');
          const { data } = await a.send('Page.captureScreenshot', { format: 'png' });
          await writeFile(`${dir}/lost-link-${from}-${link ? 'link' : 'plain'}.png`, Buffer.from(data, 'base64'));
        }
        assert.ok(seen?.drawn.includes(words.trim()), 'every word is there');
        assert.ok(seen.inside, `whole and inside the window: ${seen.box}`);
        assert.ok(seen.same && seen.lines.length > 2, 'the lines are those that were drawn');
        // Where a line ends with no space: only inside the link, never inside an ordinary word.
        const start = link ? seen.drawn.indexOf(words.trim().split(' ').find((each) => each.includes(LINK))) : -1;
        const cuts = seen.lines.slice(0, -1).map((/** @type {string} */ _, /** @type {number} */ i) =>
          seen.lines.slice(0, i + 1).join('').length).filter((/** @type {number} */ n) =>
          !/\s/.test(seen.drawn.slice(n - 1, n + 1)));
        for (const n of cuts) assert.ok(link && n > start && n < seen.drawn.indexOf(LINK) + LINK.length,
          `a word is cut: ${seen.drawn.slice(n - 12, n)}|${seen.drawn.slice(n, n + 12)}`);
        assert.equal(cuts.length > 0, link, 'a link that is longer than a line goes on to the next');
      } finally { await a.close(); }
    });
}
