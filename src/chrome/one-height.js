// Where only the next step shows, Publish request takes Check page's place once the check has passed (top-row.js). Its
// words are longer. Where they would need a row of their own, as at 768 px and 200 % text, the header would grow and
// push the page down as the check passes. There it stands in two lines, as wide as Check page and as high.

/** @param {HTMLElement} header */
export function keepOneHeight(header) {
  const win = header.ownerDocument.defaultView;
  const check = /** @type {HTMLElement | null} */ (header.querySelector('#check'));
  const group = /** @type {HTMLElement | null} */ (header.querySelector('[data-slot=agility-publish]'));
  const word = check?.querySelector('button');
  const publish = /** @type {HTMLElement | null | undefined} */ (group?.querySelector('[data-slot=button]'));
  if (!win?.MutationObserver || !check || !group || !word || !publish) return;
  const lines = (/** @type {number} */ wide) => Object.assign(publish.style, wide
    // Check page's unseen edge stands outside the page's edge, by --word.
    ? { boxSizing: 'border-box', inlineSize: `calc(${wide}px - var(--word))`, paddingBlock: '0', whiteSpace: 'normal',
      lineHeight: '1.1', textAlign: 'center' }
    : { boxSizing: '', inlineSize: '', paddingBlock: '', whiteSpace: '', lineHeight: '', textAlign: '' });
  const fit = () => {
    lines(0);
    if (check.style.display !== 'none') return;
    const high = header.offsetHeight, { position } = group.style;
    // As it was before the check. Out of the row, not gone: what has the focus keeps it.
    check.style.display = 'inline-grid';
    group.style.position = 'absolute';
    const was = header.offsetHeight, wide = word.getBoundingClientRect().width;
    check.style.display = 'none';
    group.style.position = position;
    if (was < high) lines(wide);
  };
  new win.MutationObserver(fit).observe(header, { attributeFilter: ['data-next'] });
  if (win.ResizeObserver) new win.ResizeObserver(fit).observe(header);
  fit();
}
