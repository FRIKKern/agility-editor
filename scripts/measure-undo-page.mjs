// For a measurement, never merged. What measure-undo-round.mjs runs in the page.

/** Times a fixed loop, to see that the CPU is slowed. */
export const LOOP = `(() => { const t = performance.now(); let x = 0;
  for (let i = 0; i < 1e7; i++) x = (x + i * 7) % 1000003;
  return performance.now() - t + x * 0; })()`;
const LONG = 'The photo “A row of pine trees along the old railway line near the bridge” is on its way to the'
  + ' page, and stays here until it has arrived. Nothing you write meanwhile is lost.';
/** The long message has no room in the row beside Undo and Redo. It is written where a photo's words stand, right after
 * the closed form's own (panel-line-said.js): an answer that nobody takes away while the page scrolls. Says whether it
 * is drawn. */
export const SAY = `(() => {
  const go = document.querySelector('[data-slot=agility-said-line] ui-button[aria-label="Go to the field"]');
  const words = go?.closest('[data-slot=agility-said-line] > div').nextElementSibling?.querySelector('p');
  if (!words) throw new Error('no place for a long message');
  words.textContent = ${JSON.stringify(LONG)};
  return new Promise((done) => setTimeout(() => done(words.checkVisibility()), 300));
})()`;
/** Counts the changes of `data-hang` from now on, as the browser tells them, the same value again too. */
export const COUNT = `(() => { window.hangs = 0; new MutationObserver((all) => { window.hangs += all.length; })
  .observe(document.querySelector('[data-slot=agility-said]'), { attributeFilter: ['data-hang'] }); })()`;
export const READY = `document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly === false
  && !!customElements.get('ui-select')
  && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`;

export const HOLDS = (/** @type {string} */ part) => `!!document.activeElement?.closest('${part}')`;
export const PUBLISH = '[data-slot=agility-publish]';
/** To the result, as the test goes there, and on to p-see in the one moment that counts: the page has been told of the
 * first scroll, and the focus hasn't gone on yet. */
export const FORCED = `(async () => {
  const see = document.querySelector('bp-agility [data-block-id="p-see"]');
  document.querySelector('#proof-surfaces').scrollIntoView({ block: 'center' });
  await new Promise((done) => requestAnimationFrame(() => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = done;
    port2.postMessage(0);
  }));
  const gap = ${HOLDS('#check')};
  see.scrollIntoView({ block: 'center' });
  await new Promise((done) => setTimeout(done, 500));
  const r = see.getBoundingClientRect();
  return { gap, lost: !see.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) };
})()`;
