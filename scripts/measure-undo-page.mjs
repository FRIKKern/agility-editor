// For a measurement, never merged. What measure-undo-round.mjs runs in the page.

/** Times a fixed loop, to see that the CPU is slowed. */
export const LOOP = `(() => { const t = performance.now(); let x = 0;
  for (let i = 0; i < 1e7; i++) x = (x + i * 7) % 1000003;
  return performance.now() - t + x * 0; })()`;
/** Counts the changes of `data-hang` from now on, as the browser tells them, the same value again too. */
export const COUNT = `(() => { window.hangs = 0; new MutationObserver((all) => { window.hangs += all.length; })
  .observe(document.querySelector('[data-slot=agility-said]'), { attributeFilter: ['data-hang'] }); })()`;
export const READY = `document.readyState === 'complete' && document.querySelector('bp-agility')?.readOnly === false
  && !!customElements.get('ui-select')
  && !!document.querySelector('[data-slot=agility-viewport-bar] [data-slot=select-trigger]')`;
