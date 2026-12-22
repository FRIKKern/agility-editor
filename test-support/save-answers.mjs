// Barkpark's real answers to a save, recorded from synthetic pages (barkpark-answers.json; the stored page is left
// out of a receipt), served over the field flow's fake Barkpark. `production-*` accepts a draft that breaks a field
// rule and warns; `strict-*` refuses it.
import { readFileSync } from 'node:fs';
import { createM1Page } from '../src/model/m1-page.js';
import { service } from './field-flow-service.mjs';

/** @type {Record<string, { status: number, headers: Record<string, string>, response: any }>} */
export const ANSWERS = JSON.parse(readFileSync(new URL('./barkpark-answers.json', import.meta.url), 'utf8'));
export const PHRASE = 'Our weekend guide to the coast ';
/** Words of `count` characters. @param {number} count */
export const long = (count) => PHRASE.repeat(Math.ceil(count / PHRASE.length)).slice(0, count);
export const NAME = 'Paragraph “Our weekend guide to the coast Our weekend…”';
/** What must never reach an author: paths, codes, ids, JSON and HTML. */
export const RAW = /\/sections|string_too|validation_failed|rate_limited|request_id|GPN|details|schema|[<>{}]/;

/** Blocks as in the recorded pages: a heading, a paragraph (blocks/1), a figure and an action (blocks/3). */
export function storyPage() {
  const section = createM1Page();
  return { id: 'story', draft: true, rev: 'a', updatedAt: null, sections: [section], fields: [],
    readingOrder: section.blocks.map(({ id }) => id), values: {} };
}

/** `answer` is the next saves' answer: a recorded name, a function giving a Response, or nothing for a plain save. */
export function answering(page = storyPage()) {
  const backend = service(page);
  /** @type {string | (() => Response) | undefined} */ let answer;
  /** @type {(() => unknown) | undefined} runs once, while the next save is on its way */ let during;
  let saves = 0;
  const request = async (/** @type {any} */ url, /** @type {any} */ init) => {
    if (init.method !== 'POST') return backend.options.request(url, init);
    saves += 1;
    const meanwhile = during;
    during = undefined;
    await meanwhile?.();
    if (typeof answer === 'function') return answer();
    if (!answer) return backend.options.request(url, init);
    const { status, headers, response } = structuredClone(ANSWERS[answer]);
    if (status === 200) {
      await backend.options.request(url, init);
      response.results[0].document._rev = backend.page.rev;
    }
    return Response.json(response, { status, headers });
  };
  return { options: { ...backend.options, request }, get page() { return backend.page; }, get saves() { return saves; },
    set answer(/** @type {string | (() => Response) | undefined} */ next) { answer = next; },
    set during(/** @type {() => unknown} */ next) { during = next; } };
}

/** Whether leaving the page warns. Listeners added during a test are dropped after it. @param {any} window
 * @param {{ after: (run: () => void) => void }} t */
export function leaving(window, t) {
  const add = window.addEventListener;
  /** @type {any[]} */ const added = [];
  window.addEventListener = (/** @type {any[]} */ ...args) => {
    if (args[0] === 'beforeunload') added.push(args[1]);
    return add.apply(window, args);
  };
  t.after(() => {
    window.addEventListener = add;
    for (const listener of added) window.removeEventListener('beforeunload', listener);
  });
  return () => !window.dispatchEvent(new window.Event('beforeunload', { cancelable: true }));
}
