// The seven PortableDoc catalog types as a site page draws them (page-render.js blockHtml), each block stored with
// hostile words: the markup is the semantic element docs/TYPE-CONTRACTS.md names, every stored word comes back as
// the same text, and nothing stored becomes a script, an event handler or a script address.
import { createRequire } from 'node:module';

// Read as the repo's other jsdom users read it: required, so its own sources stay out of the typecheck.
const { JSDOM } = createRequire(import.meta.url)('jsdom');
const { DOMParser } = new JSDOM('').window;

export const CATALOG = ['expandable', 'eyebrow', 'gallery', 'pullquote', 'steps', 'tabs', 'toc'];
const X = '<script>alert(1)</script>"\'><img src=x onerror=alert(1)>&amp;';
const words = (/** @type {string} */ tag) => `${tag} ${X}`;
const child = (/** @type {string} */ id, /** @type {string} */ tag) => ({ id, type: 'paragraph', text: words(tag) });

/** Each type's stored block and what its markup must hold. `root` is its outer element, `texts` the stored words that
 * must come back as text, `has` selectors inside it that must match. */
export const CASES = [
  { type: 'eyebrow', root: 'P', block: { text: words('eyebrow') }, texts: ['eyebrow'], has: [] },
  { type: 'pullquote', root: 'BLOCKQUOTE', block: { text: words('pull') }, texts: ['pull'], has: ['p'] },
  { type: 'toc', root: 'NAV', block: { title: words('toc'), numbered: true, depth: 2, items: [
    { text: words('one'), level: 1, anchor: 'one"><b>' }, { text: words('two'), level: 2, anchor: 'javascript:x()' },
    { text: words('deep'), level: 3, anchor: 'deep' }] },
  texts: ['one', 'two'], missing: ['deep'], has: ['ol > li > a[href^="#"]', 'ol > li > ol > li > a[href^="#"]'] },
  { type: 'steps', root: 'OL', block: { steps: [{ title: words('first'), blocks: [child('s1', 'inside')] },
    { title: words('second'), text: words('then') }] },
  texts: ['first', 'second', 'then', 'inside'], has: ['li > p > strong', 'li > [data-agility-child="s1"]'] },
  { type: 'expandable', root: 'DETAILS', open: true, block: { summary: words('more'), open: true,
    blocks: [child('e1', 'hidden')] }, texts: ['more', 'hidden'], has: ['summary', '[data-agility-child="e1"]'] },
  { type: 'tabs', root: 'DIV', block: { tabs: [{ label: words('tab one'), blocks: [child('t1', 'pane')] },
    { label: words('tab two'), blocks: [child('t2', 'other')] }] },
  texts: ['tab one', 'tab two', 'pane', 'other'], has: ['details[name] > summary', '[data-agility-child="t2"]'] },
  { type: 'gallery', root: 'FIGURE', block: { caption: words('gallery'), items: ['https://img.test/a.png',
    { src: 'javascript:alert(1)', alt: words('alt') }, { src: 'https://img.test/b.png', alt: words('b') }] },
  texts: ['gallery'], has: ['ul > li > figure', 'figcaption'] },
];

/** @param {Element} el */
const unsafe = (el) => [...el.attributes].flatMap((a) => /^on/i.test(a.name) ? [`${el.tagName} ${a.name}`]
  : /^\s*(javascript|data|vbscript):/i.test(a.value) && /^(href|src|action|formaction)$/i.test(a.name)
    ? [`${el.tagName} ${a.name}=${a.value}`] : []);

/** One case drawn and read back. @param {Function} blockHtml @param {(typeof CASES)[number]} c */
function auditCase(blockHtml, c) {
  const failures = [], fail = (/** @type {string} */ what) => failures.push(`${c.type}: ${what}`);
  const id = `${c.type}-1`;
  const html = blockHtml({ id, type: c.type, ...c.block }, undefined, new Set(), undefined, 's1');
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root || doc.body.children.length !== 1) return [`${c.type}: draws ${doc.body.children.length} elements`];
  if (root.tagName !== c.root) fail(`draws a ${root.tagName}, not a ${c.root}`);
  if (root.getAttribute('data-block') !== id) fail('the outer element is not marked with its block id');
  if (root.getAttribute('data-slot') !== `agility-${c.type}`) fail('the outer element has no agility slot');
  if (doc.querySelector('script, iframe, object, embed, style')) fail('stored words became an element');
  const bad = [...doc.body.querySelectorAll('*')].flatMap(unsafe);
  if (bad.length) fail(`unsafe attributes ${bad.join(', ')}`);
  const text = root.textContent ?? '';
  for (const t of c.texts) if (!text.includes(words(t))) fail(`"${t}" does not come back as its own text`);
  for (const t of c.missing ?? []) if (text.includes(words(t))) fail(`"${t}" is drawn past its limit`);
  for (const selector of c.has) if (!root.querySelector(selector)) fail(`has no ${selector}`);
  if (c.open !== undefined && root.hasAttribute('open') !== c.open) fail('open is not as stored');
  if (c.type === 'toc' && root.getAttribute('aria-label') !== words('toc')) fail('the nav is not named by its title');
  if (c.type === 'tabs') {
    const panels = [...root.children];
    const names = new Set(panels.map((p) => p.getAttribute('name')));
    if (panels.length !== 2 || panels.some((p) => p.tagName !== 'DETAILS') || names.size !== 1 || names.has(null)) {
      fail('tabs are not one named group of details');
    }
    if (panels.map((p) => p.hasAttribute('open')).join() !== 'true,false') fail('the first tab is not the open one');
    if (root.getAttribute('role') !== 'group') fail('the tabs have no group role');
  }
  if (c.type === 'gallery') {
    const srcs = [...root.querySelectorAll('img')].map((img) => img.getAttribute('src'));
    if (srcs.join() !== 'https://img.test/a.png,https://img.test/b.png') fail(`draws pictures ${srcs}`);
  }
  if (c.type === 'toc') {
    const hrefs = [...root.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '');
    if (hrefs.length !== 2 || hrefs.some((h) => !/^#[^"<>\s]+$/.test(h))) fail(`links ${hrefs} leave the page`);
  }
  const empty = blockHtml({ id: `${c.type}-0`, type: c.type }, undefined, new Set(), undefined, 's1');
  if (empty !== '') fail('a block with nothing to show draws markup');
  return failures;
}

/** Every catalog type drawn: the renderer's catalog must be these seven, each with its case. @param {Function}
 * blockHtml @param {readonly string[]} catalogTypes @param {string} doc docs/TYPE-CONTRACTS.md */
export function auditCatalog(blockHtml, catalogTypes, doc) {
  const failures = [];
  if ([...catalogTypes].sort().join() !== CATALOG.join()) failures.push(`the renderer's catalog is ${catalogTypes}`);
  for (const type of CATALOG) {
    if (!new RegExp(`^\\| ${type} \\| .+ \\|$`, 'm').test(doc)) failures.push(`${type}: the doc's table misses it`);
  }
  let drawn = 0;
  for (const c of CASES) {
    drawn++;
    try {
      failures.push(...auditCase(blockHtml, c));
    } catch (error) {
      failures.push(`${c.type}: threw ${error?.message}`);
    }
  }
  return { drawn, failures };
}
