// The README runs through GFM and a non-executing DOM. This covers reference links, Markdown
// images, raw HTML and multi-candidate srcsets without treating code samples as links.
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative, resolve } from 'node:path';
import { marked } from 'marked';
import { generateHero } from './generate-hero.mjs';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const hero = 'docs/images/hero.svg';
const light = 'docs/images/brand/hero-light.svg';
const dark = 'docs/images/brand/hero-dark.svg';
const banned = /\b(?:TBD|TODO|FIXME|Claude|GPT|Gemini|Astra|Opus|Fable|Neon)\b|\/Users\//i;
// The README is in the npm package too, without the files it links to, so its links have full addresses. Here they are
// followed in this checkout.
const here = (url) => url.replace(/^https:\/\/github\.com\/FRIKKern\/agility-editor\/blob\/main\//, '');
const ns = 'http://www.w3.org/2000/svg';

function checkSvg(source, file, errors) {
  const fail = (msg) => errors.push(`${file}: ${msg}`);
  if (/<!DOCTYPE|<\?xml-stylesheet/i.test(source)) return fail('external XML declarations are forbidden');
  let dom;
  try { dom = new JSDOM(source, { contentType: 'image/svg+xml' }); }
  catch { return fail('invalid XML'); }
  const doc = dom.window.document;
  const svg = doc.documentElement;
  const view = svg.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number) ?? [];
  if (svg.localName !== 'svg' || svg.namespaceURI !== ns || view.length !== 4 || !view.every(Number.isFinite)
    || view[0] !== 0 || view[1] !== 0 || view[2] !== 830 || view[3] <= 0) fail('expected SVG viewBox 0 0 830 H');
  for (const tag of ['title', 'desc']) {
    if (!svg.querySelector(`:scope > ${tag}`)?.textContent.trim()) fail(`missing ${tag}`);
  }
  const css = [...doc.querySelectorAll('style')].map((node) => node.textContent).join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const reduce = /@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{[^@]*?(animation|display)\s*:\s*none\b/i;
  if (!reduce.test(css)) fail('missing reduced-motion stop');
  if (file === hero && !/@media\s*\(prefers-color-scheme:\s*dark\)/.test(css)) fail('missing dark theme');
  const content = [css];
  for (const element of doc.querySelectorAll('*')) {
    if (/^(script|foreignObject|animate.*|set)$/i.test(element.localName) || element.namespaceURI !== ns) {
      fail(`unsafe element ${element.localName}`);
    }
    for (const attr of element.attributes) {
      if (attr.name === 'xmlns' && attr.value === ns) continue;
      if (/^on/i.test(attr.localName)) fail(`event handler ${attr.name}`);
      if (/^(href|src)$/i.test(attr.localName) && !/^#[\w.-]+$/.test(attr.value)) fail('external reference');
      content.push(attr.value);
    }
  }
  const values = content.join('\n');
  // Only local paint servers and the two embedded woff2 faces can be fetched by the image.
  const local = /url\(\s*(['"]?)(?:#[\w.-]+|data:font\/woff2;base64,[\w+/=]+)\1\s*\)/gi;
  if (/url\s*\(|@import|image-set\s*\(|\\|(?:https?|file|javascript):|\/\//i.test(values.replace(local, ''))) {
    fail('external URL or unsafe CSS');
  }
  for (const [, count] of values.matchAll(/\bsteps\s*\(\s*([^,)]*)/gi)) {
    if (!/^[1-9]\d*$/.test(count.trim())) fail('steps must be a positive integer');
  }
  if (banned.test(svg.textContent.replace(local, ''))) fail('placeholder, model name or local path');
  dom.window.close();
}

function checkPictures(doc, failures) {
  const pictures = doc.querySelectorAll('picture');
  let linked = false;
  for (const pic of pictures) {
    const pair = {};
    for (const source of pic.querySelectorAll('source')) {
      const scheme = source.media.match(/^\(prefers-color-scheme:\s*(dark|light)\)$/i)?.[1];
      if (scheme) pair[scheme] = source.srcset.trim();
    }
    const fallback = pic.querySelector('img')?.getAttribute('src');
    if (!pair.dark || !pair.light || pair.dark === pair.light || !fallback) {
      failures.push(`${fallback ?? 'picture'}: need dark and light sources and an image`);
    }
    if (here(pic.closest('a')?.getAttribute('href') ?? '') === hero && pair.dark === dark
      && pair.light === light && fallback === light) linked = true;
  }
  if (!linked) failures.push('missing linked light and dark hero');
  for (const img of doc.querySelectorAll('img')) {
    if (!img.alt.trim() || !img.getAttribute('src')?.trim()) failures.push('image needs src and alt text');
  }
}

function checkLinks(root, doc, failures) {
  const seen = new Set();
  const inspect = (address, image) => {
    const url = here(address);
    if (/^(?:https?:|mailto:|\/\/)/i.test(url)) return;
    let path, fragment;
    try {
      path = decodeURIComponent(url.split(/[?#]/)[0] || (url.startsWith('#') && !image ? 'README.md' : ''));
      fragment = decodeURIComponent(url.split('#')[1] ?? '');
    }
    catch { return failures.push(`invalid link ${url}`); }
    const dest = resolve(root, path);
    if (!path || !existsSync(dest) || relative(root, realpathSync(dest)).startsWith('..')
      || (image && !statSync(dest).isFile())) return failures.push(`missing or outside repository: ${url}`);
    if (fragment && /\.md$/i.test(path)) {
      const target = path === 'README.md' ? doc : JSDOM.fragment(marked.parse(readFileSync(dest, 'utf8')));
      const headings = [...target.querySelectorAll('h1,h2,h3,h4,h5,h6')];
      const slugs = headings.map((h) =>
        h.textContent.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replaceAll(' ', '-'));
      if (!target.getElementById(fragment) && !slugs.includes(fragment)) failures.push(`missing heading: ${url}`);
    }
    if (seen.has(dest)) return;
    seen.add(dest);
    if (/\.svg$/i.test(path)) checkSvg(readFileSync(dest, 'utf8'), path, failures);
  };
  for (const node of doc.querySelectorAll('[href],[src],[srcset]')) {
    for (const attr of ['href', 'src']) {
      if (node.hasAttribute(attr)) inspect(node.getAttribute(attr).trim(), attr === 'src');
    }
    if (node.hasAttribute('srcset')) {
      for (const ref of node.getAttribute('srcset').split(',')) inspect(ref.trim().split(/\s+/)[0], true);
    }
  }
  return seen.size;
}

export function checkReadme(root) {
  root = realpathSync(root);
  const file = join(root, 'README.md');
  const markdown = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (!markdown.trim()) return { inputs: 0, failures: ['README.md missing or empty'] };
  const failures = [];
  if (banned.test(markdown)) failures.push('README.md: placeholder, model name or local path');
  const dom = new JSDOM(marked.parse(markdown, { async: false }));
  const doc = dom.window.document;
  checkPictures(doc, failures);
  const inputs = checkLinks(root, doc, failures);
  dom.window.close();
  failures.push(...generateHero(['--check'], root));
  return { inputs, failures };
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const { inputs, failures } = checkReadme(resolve(import.meta.dirname, '..'));
  if (failures.length) {
    for (const error of failures) console.error(error);
    process.exitCode = 1;
  } else console.log(`README: ${inputs} local targets checked, generated hero current`);
}
