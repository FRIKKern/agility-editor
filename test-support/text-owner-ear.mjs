// What the author sees and is told, for the text-owner cases: the words on the page, and everything the page says while
// a case runs, held up against what the server had answered at that moment.
import { isDeepStrictEqual } from 'node:util';
import { EDITOR } from './dev-editor-tab.mjs';
import { SAVED, SAVING } from './text-owner-words.mjs';

const BOX = '[data-slot=agility-text]', FORM = '[aria-label="Edit paragraph"][role=group]';

/** What is seen in the editor: each block's words, with the words of an open box in their place, and an open form. */
export function look() {
  const canvas = document.querySelector('[data-slot=agility-canvas]');
  const words = (/** @type {any} */ el) => el.localName === 'textarea' ? el.value : el.innerText;
  const list = [...canvas.querySelectorAll('[data-block-id]')].flatMap((block) => {
    const form = block.querySelector('[aria-label="Edit paragraph"][role=group]');
    return [...block.querySelectorAll('h1, h2, h3, p')].filter((el) => !form?.contains(el) && !el.querySelector('p'))
      .map((el) => ({ id: /** @type {HTMLElement} */ (block).dataset.blockId,
        text: words(el.querySelector('textarea') ?? el).trim() })).filter(({ text }) => text);
  });
  return { list, form: /** @type {any} */ (document.querySelector('[aria-label="Edit paragraph"][role=group] textarea'))
    ?.value ?? null };
}

/** @param {{ evaluate: (code: string) => Promise<any> }} tab
 * @param {{ answered: { t: number, texts: string[] }[], first: string[] }} server @param {'page' | 'app'} at
 * @param {string} line where the page speaks of saving */
export function ear({ evaluate }, server, at, line) {
  /** What the page tells the author now: every status and alert in sight, but not the reason under Publish request,
   * which is there all the time. */
  const TOLD = `[...document.querySelectorAll('[role=status], [role=alert], [aria-live]')]
    .filter((el) => !el.closest('[data-slot=agility-publish]') && el.innerText.trim()
      && el.getBoundingClientRect().width > 2).map((el) => el.innerText.trim())`;
  const told = () => evaluate(TOLD);
  /** That, and what stands in the panel, Proof, Fill from a field and History while those are away
   * (src/chrome/panel-away.js). What comes later is held up against this: a line that was there before the author
   * wrote, and is seen again as the text closes, tells nothing new. */
  const there = () => evaluate(`(() => {
    const parts = document.querySelectorAll('.inspector, .panel, [data-slot=agility-history-panel]');
    const away = [...parts].filter((el) => el.style.visibility === 'hidden');
    for (const el of away) el.style.visibility = '';
    const lines = ${TOLD};
    for (const el of away) el.style.visibility = 'hidden';
    return lines; })()`);
  /** Writes down everything the page says of saving, with the words on it and in an open box at that moment. */
  const listen = () => evaluate(`(() => { const said = document.querySelector('${line}'), was = new WeakMap();
    window.heard = [];
    addEventListener('focusin', ({ target }) => was.has(target) || was.set(target, target.value), true);
    const note = () => { const box = document.activeElement.closest('${BOX}, ${FORM} textarea');
      heard.push({ t: Date.now(), line: said.textContent, box: Boolean(box && box.value !== (was.get(box) ?? '')),
        texts: ${EDITOR}.section.blocks.map((block) => block.heading ?? block.text ?? '') }); };
    note();
    new MutationObserver(note).observe(said, { childList: true, characterData: true, subtree: true }); })()`);
  /** What was said too early: "Saved" while a box held changes, or while the page was ahead of the last answer. */
  const falseWords = async () => {
    const heard = /** @type {{ t: number, line: string, box: boolean, texts: string[] }[]} */ (await evaluate('heard'));
    const wrong = heard.filter(({ t, line, box, texts }, i) => {
      const claim = SAVED.test(line);
      const quiet = at === 'page' && !line && i > 0 && SAVING.test(heard[i - 1].line);
      const known = server.answered.findLast((each) => each.t <= t + 5)?.texts ?? server.first;
      return (claim && box) || ((claim || quiet) && !isDeepStrictEqual(texts, known));
    });
    return { why: wrong.length ? ['says that all is saved too early'] : [], heard: heard.map(({ line }) => line) };
  };
  return { told, there, listen, falseWords };
}
