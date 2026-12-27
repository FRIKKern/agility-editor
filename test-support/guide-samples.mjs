// Every sample in docs/SDK.md, to be run as it is written, and a page for them to run in.
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

export const { window } = new JSDOM('<main></main>', { url: 'https://example.org' });
export const { document, HTMLElement, customElements, Event, CustomEvent, DOMParser } = window;
Object.assign(globalThis, { document, HTMLElement, customElements, Event, CustomEvent, DOMParser,
  addEventListener: window.addEventListener.bind(window), removeEventListener: window.removeEventListener.bind(window),
  CSS: { escape: (/** @type {string} */ id) => id } });

export const guide = readFileSync(new URL('../docs/SDK.md', import.meta.url), 'utf8');
/** The samples by what each is found by. @type {Record<string, string>} */
export const SAMPLES = Object.fromEntries([...guide.matchAll(/```js\n([\s\S]*?)```/g)].map(([, code]) => [
  Object.entries({ mount: 'setViewport', section: 'const section', barkpark: 'session.accessToken',
    theirs: 'openTheirs', leave: 'const warn', rich: 'createRichTextEditor', headings: 'const headings',
    scene: 'scene.inert', parts: 'mountBindingPanel', render: 'renderPageShape' })
    .find(([, sign]) => code.includes(sign))?.[0] ?? `unknown: ${code}`, code]));
const Run = Object.getPrototypeOf(async () => {}).constructor;
/** Runs samples as they are, but for the imports, which come as `given`. @param {string[]} names
 * @param {Record<string, unknown>} given @param {string} [gives] what comes back */
export function run(names, given, gives = '') {
  const code = names.map((name) => SAMPLES[name].replace(/^import .*$/gm, '')).join('\n');
  return new Run(...Object.keys(given), `${code}\nreturn { ${gives} };`)(...Object.values(given));
}
