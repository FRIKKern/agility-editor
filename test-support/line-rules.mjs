// The rules that place an article's words by its inset, each with its whole selector list, so that one more kind of
// block in any of them shows.

/** @param {string} css @returns {[selector: string, property: string][]} */
export function insetRules(css) {
  return [...css.matchAll(/([^{}]+)\{([^{}]*var\(--inset\)[^{}]*)\}/g)].map(([, selector, body]) =>
    [selector.replace(/\s+/g, ' ').trim(), /([\w-]+):\s*var\(--inset\)/.exec(body)?.[1] ?? '']);
}

/** @param {string} scope @returns {[string, string][]} */
export function readerRules(scope) {
  const block = `${scope} [data-article] [data-slot=agility-block]`;
  return [
    [`${block}:has(> :is([dir],ul,ol))`, 'padding-inline-start'],
    [`${block}:has(> blockquote)`, 'padding-inline-start'],
    [`${block}:has(> :is(a,h1)), ${block}:has(> :is([dir],ul,ol,blockquote)):has(:dir(rtl))`, 'padding-inline-end'],
  ];
}

/** The editor sets the start inline (startOnLine). @type {[string, string][]} */
export const EDITOR_RULES = [['&:has(>:is(a,h1)),&[data-line]:has(:dir(rtl))', 'padding-inline-end']];

