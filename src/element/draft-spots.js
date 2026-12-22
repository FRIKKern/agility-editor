// A new paragraph hangs below the one it follows until it is stored, after a refusal for a while. When
// other paragraphs go in at that place first, it stays below them, on the page and in what is sent.

/** The block a draft hangs below, and those that went in there later. @typedef {string[]} Spot */

/** @param {(id: string) => boolean} hasBlock */
export function draftSpots(hasBlock) {
  /** @type {Set<Spot>} */ const spots = new Set();
  /** @param {Spot} spot */
  const below = (spot) => spot.slice().reverse().find(hasBlock) ?? spot[0];
  return {
    below,
    hang(/** @type {string} */ id) { const spot = [id]; spots.add(spot); return spot; },
    /** `last` goes in below `id`, so what hangs there moves on. A refusal takes that back.
     * @template {string | Promise<string>} T @param {Spot} own @param {string} id @param {string | undefined} last
     * @param {() => T} send @returns {T} */
    pushDown(own, id, last, send) {
      const moved = last ? [...spots].filter((spot) => spot !== own && below(spot) === id) : [];
      for (const spot of moved) spot.push(/** @type {string} */ (last));
      const over = (/** @type {string} */ why) => {
        if (why) for (const spot of moved) spot.splice(spot.lastIndexOf(/** @type {string} */ (last)), 1);
        else spots.delete(own);
      };
      const result = send();
      if (typeof result === 'string') over(result); else result.then(over);
      return result;
    },
  };
}
