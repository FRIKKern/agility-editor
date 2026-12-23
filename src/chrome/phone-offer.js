// The way back to the wide page's order, for a phone page that has its own. Its fixed place is at the bottom of View,
// under a line, as nothing else there changes the page. Right after a move on the wide page that the phone page doesn't
// follow, it stands beside the words about that move too (../element/key-note.js).
import { createChromeButton } from './button.js';

export const FOLLOW = 'Follow the wide page';
/** `follow` is missing where the phone page can't follow just now: then `text` says why.
 * @typedef {{ text: string, apart: string, disabled: boolean, follow?: (focus?: boolean) => void }} Offer */
/** @type {WeakMap<Element, { now?: Offer, heard: Set<() => void> }>} */
const offers = new WeakMap();
const entry = (/** @type {Element} */ bar) => {
  const made = offers.get(bar) ?? { heard: new Set() };
  offers.set(bar, made);
  return made;
};

/** What the editor offers now, by its bar. @param {Element} bar */
export const offerOf = (bar) => offers.get(bar)?.now;
/** @param {Element} bar @param {Offer | undefined} next */
export function setOffer(bar, next) {
  const { now, heard } = entry(bar);
  if (!now && !next) return;
  entry(bar).now = next;
  for (const hear of heard) hear();
}

/** The button. It is there while there is something to follow. @param {Document} doc @param {Element} bar
 * @param {boolean} focus whether focus goes to the chosen block after it @param {() => void} [pressed] */
export function followButton(doc, bar, focus, pressed) {
  const { host, setDisabled } = createChromeButton(doc, FOLLOW, () => {
    const offer = offerOf(bar);
    pressed?.();
    offer?.follow?.(focus);
  }, true);
  const sync = () => { setDisabled(offerOf(bar)?.disabled ?? true); };
  sync();
  entry(bar).heard.add(sync);
  return { host, stop: () => entry(bar).heard.delete(sync) };
}

let fields = 0;
/** Its place in View. @param {Document} doc @param {Element} bar @param {() => void} changed
 * @param {() => void} pressed before the page follows */
export function offerField(doc, bar, changed, pressed) {
  const field = doc.createElement('div'), button = followButton(doc, bar, false, pressed);
  field.dataset.slot = 'agility-phone-order';
  const [text, apart] = [0, 1].map(() => {
    const line = doc.createElement('p');
    line.style.cssText = 'margin:0;font-size:0.875rem;line-height:1.4;overflow-wrap:anywhere';
    return line;
  });
  text.id = `agility-phone-order-${++fields}`;
  apart.id = `${text.id}-apart`;
  button.host.children[0]?.setAttribute('aria-describedby', `${text.id} ${apart.id}`);
  field.append(text, apart, button.host);
  const sync = () => {
    const now = offerOf(bar);
    field.style.cssText = now ? 'display:grid;gap:calc(var(--ui-spacing, 0.25rem)*2);justify-items:start;'
      + 'box-sizing:border-box;inline-size:100%;max-inline-size:22rem;border-block-start:1px solid var(--ui-border);'
      + 'padding-block-start:calc(var(--ui-spacing, 0.25rem)*4)' : 'display:none';
    text.textContent = now?.text ?? '';
    apart.textContent = now?.apart ?? '';
    apart.hidden = !now?.apart;
    button.host.hidden = !now?.follow;
    changed();
  };
  entry(bar).heard.add(sync);
  return { field, sync, stop() { button.stop(); entry(bar).heard.delete(sync); } };
}
