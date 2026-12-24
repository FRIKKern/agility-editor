// For a measurement, never merged. Before each round the version's server has its first page again: it keeps what
// Apply saves, and with nothing left to apply a lost Apply would look like one that went in.

/** What a round writes into the link's label before it presses Apply. */
export const CHANGED = 'Changed';

/** @param {string} url @param {(to: URL, how?: object) => Promise<any>} [ask] */
export async function reset(url, ask = fetch) {
  const done = await ask(new URL('/api/reset', url), { method: 'POST' });
  if (!done.ok) throw new Error(`the reset was refused: ${done.status}`);
  const page = await (await ask(new URL('/api/draft', url))).json();
  const link = page.section?.blocks.find((/** @type {any} */ one) => one.id === 'a1');
  if (page.start !== true || !link || link.label === CHANGED) throw new Error('the reset left another page');
}
