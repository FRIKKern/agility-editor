// The one live region of the bar's place for words (said-place.js): it reads each message once, and gathers what is
// said at one time.
/** @typedef {import('./said-place.js').Place} Place */

/** How long to gather what is said at one time, and how long it stays for a screen reader to come upon, in ms. */
const GATHER = 50, STAY = 2000;

/** @param {Place} place @param {() => void} run @param {number} ms */
export function later(place, run, ms) {
  const timer = setTimeout(() => {
    place.timers.delete(timer);
    run();
  }, ms);
  place.timers.add(timer);
}

/** Reads `words` to a screen reader, once. New elements are read also when they say the same as before.
 * @param {Place} place @param {string} words */
export function readOut(place, words) {
  const { aloud, queue } = place;
  if (!place.stop || queue.push(words) > 1) return;
  later(place, () => {
    const said = queue.splice(0).map((text) => {
      const one = aloud.ownerDocument.createElement('p');
      one.textContent = text;
      return one;
    });
    aloud.replaceChildren?.(...said);
    later(place, () => { for (const one of said) one.remove(); }, STAY);
  }, GATHER);
}
