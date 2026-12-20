import { SITE_BREAKPOINT } from '../../src/geometry/breakpoints.js';
import {
  failedAltCss, figureBoxStyle, figureCropStyle, figureSizeAttributes, imageStyle,
} from '../../src/canvas/figure.js';
import { articleColumn } from '../../src/model/article.js';
import { actionWords, headingWords } from '../../src/model/block-words.js';
import { canvasLabel, effectiveFrame, resolvePlaces, sectionPadding, tokenVar } from '../../src/canvas/grid.js';
import { headingFitCss } from '../../src/canvas/lead.js';
import { blockHtml, imageFallback } from '../../src/canvas/page-render.js';
import { measureStyle, needsMeasure, TYPE_TOKENS } from '../../src/canvas/reader-type.js';
import { ARTICLE_WORDS, FIT_WORDS } from '../../src/canvas/prose.js';

/** @typedef {import('../../src/model/types.js').Block} Block */
/** @typedef {import('../../src/model/types.js').Section} Section */
/** @typedef {{ frame?: 'wide' | 'compact' }} CssOptions */
/** @typedef {{ cssHrefs?: string[], title?: string, lang?: string }} HtmlOptions */

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const RASTER = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z0-9+/]+={0,2}$/i;
const DEFAULT_CSS = ['/barkui/tokens.css', '/barkui/css/base.css', '/live.css'];

/** @param {unknown} text */
export function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (char) => ENTITIES[char]);
}

/** @param {unknown} value @param {RegExp} allowed */
function safeUrl(value, allowed) {
  if (typeof value !== 'string' || !value || /[\s\\\p{Cc}\p{Bidi_Control}]/u.test(value)) return '';
  if (allowed.test(value)) return URL.canParse(value) ? value : '';
  return value.startsWith('//') || /^[^/?#]*:/.test(value) ? '' : value;
}

/** Relative, HTTP(S), mailto and tel links. An empty result omits the attribute. @param {unknown} href */
export function sanitizeHref(href) {
  return safeUrl(href, /^(?:https?:\/\/|mailto:[^:]|tel:[^:])/i);
}

/** Relative, HTTP(S) and base64 raster image URLs. @param {unknown} src */
export function sanitizeSrc(src) {
  return safeUrl(src, /^(?:https?:\/\/)/i) || (typeof src === 'string' && RASTER.test(src) ? src : '');
}

/** @param {string} name @param {string} value */
function urlAttribute(name, value) {
  return value ? ` ${name}="${escapeHtml(value)}"` : '';
}

/** @param {Block} block */
function renderBlock(block, article) {
  const marker = ` data-block="${escapeHtml(block.id)}"`;
  if (block.type === 'heading' || typeof block.heading === 'string') {
    const level = typeof block.level === 'number' && !Number.isNaN(block.level) ? block.level : 2;
    const tag = `h${Math.min(6, Math.max(1, Math.round(level)))}`;
    const words = headingWords(block) ?? canvasLabel(block, '');
    return `<${tag}${marker} dir="auto"${measureStyle(words, '', 'cell', 'bold')}>${escapeHtml(words)}</${tag}>`;
  }
  if (block.type === 'figure' || block.type === 'image') {
    const src = urlAttribute('src', sanitizeSrc(block.src));
    const alt = escapeHtml(typeof block.alt === 'string' ? block.alt : '');
    // Both images reserve the same box before loading (figure.js).
    if (!src && needsMeasure(block.alt)) {
      return `<div>${imageFallback(block, marker.trim())}</div>`;
    }
    const box = src ? figureBoxStyle(block) : '';
    const shape = (src ? figureSizeAttributes(block) : []).map(([name, value]) => ` ${name}="${value}"`).join('')
      + imageStyle(block.alt, box);
    const image = `<img${marker}${src} alt="${alt}"${shape}>`;
    const sizer = src ? `<img class="live-image-size"${src} alt="${alt}" aria-hidden="true"${shape}>` : '';
    const caption = block.caption ?? block.text;
    const words = canvasLabel(block, '');
    const foot = caption != null ? `<figcaption${measureStyle(caption)}>${escapeHtml(caption)}</figcaption>`
      : words ? `<span class="live-image-size" aria-hidden="true">${escapeHtml(words)}</span>` : '';
    return `<figure>${image}${sizer}${foot}</figure>`;
  }
  const text = typeof block.text === 'string' ? block.text
    : typeof block.content === 'string' ? block.content : canvasLabel(block, '');
  if (block.type === 'action') {
    const words = actionWords(block);
    const label = typeof words === 'string' ? words : text;
    const href = label ? urlAttribute('href', sanitizeHref(block.href)) : '';
    return `<a${marker} dir="auto"${href}${measureStyle(label, '', 'cell')}>${escapeHtml(label)}</a>`;
  }
  return `<div>${blockHtml(block, undefined, new Set(), undefined, undefined, article)}</div>`;
}

const BASE_CSS = `:root[data-skin="neutral"] { ${TYPE_TOKENS} }
body {
  margin: 0;
  font-family: var(--ui-font-sans, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif);
  font-size: var(--agility-type-body);
  line-height: 1.5;
  color: var(--ui-foreground);
  background-color: var(--ui-background);
}
[data-section], [data-section] > * {
  box-sizing: border-box;
  position: relative;
  border: 1px solid var(--ui-border);
  background-color: var(--ui-background);
}
[data-section] {
  --ui-spacing: min(2.5vw, 0.25rem);
  --agility-unit: min(1.25vw, var(--ui-spacing, 0.25rem));
  --agility-row-s: calc(var(--agility-unit) * 8);
  --agility-row-m: calc(var(--agility-unit) * 12);
  --agility-row-l: calc(var(--agility-unit) * 16);
  --agility-gap-s: calc(var(--agility-unit) * 2);
  --agility-gap-m: calc(var(--agility-unit) * 4);
  --agility-gap-l: calc(var(--agility-unit) * 6);
  --live-cell-padding: calc(var(--agility-unit) * 3);
  isolation: isolate;
  display: grid;
  grid-template-columns: repeat(var(--agility-cols), minmax(0, 1fr));
  grid-auto-rows: minmax(var(--agility-row, var(--agility-row-m)), auto);
  row-gap: var(--agility-gap, var(--agility-gap-m));
  column-gap: min(var(--agility-gap, var(--agility-gap-m)), 100% / var(--agility-cols));
  padding: var(--agility-gap-s);
  ${FIT_WORDS}
}
[data-section] > * {
  min-width: 0;
  margin: 0;
  padding: var(--live-cell-padding);
  color: var(--ui-foreground);
  overflow-wrap: anywhere;
}
[data-section] :is(ul, ol) { padding-inline-start: min(1em, 15vw); }
[data-section] > div > :first-child { margin-block: 0; }
[data-section] div a[data-slot] { display: block; width: fit-content; }
[data-section] img[data-agility-child] { display: block; height: auto; max-width: 100%; }
${headingFitCss('[data-section]')}
[data-section] > a { text-wrap: pretty; }
${failedAltCss('[data-section]')}
[data-section] img[data-measured-alt] { position: relative; }
[data-section] > figure > img[data-measured-alt]::after { inset: var(--live-cell-padding); }
[data-section] > figure { display: flex; flex-direction: column; }
[data-section] > figure > img[data-block] {
  box-sizing: content-box;
  position: absolute;
  inset: 0 auto auto 0;
  width: calc(100% - 2 * var(--live-cell-padding));
  height: auto;
  padding: var(--live-cell-padding);
}
[data-section] > figure > .live-image-size { visibility: hidden; flex: none; }
[data-section] > figure > img.live-image-size {
  display: block;
  align-self: flex-start;
  width: 100%;
  height: auto;
}
[data-section] > figure > figcaption {
  position: relative;
  margin-block-start: auto;
  background-color: var(--ui-background);
}`;

/** @param {Section} section @param {'compact' | 'wide'} name */
function frameCss(section, name) {
  const frame = section.layout.frames[effectiveFrame(section, name)];
  const cols = Number.isInteger(frame?.cols) && frame.cols > 0 ? frame.cols : name === 'wide' ? 24 : 8;
  const places = resolvePlaces(section, name);
  let nextRow = 1;
  for (const { area } of Object.values(places)) {
    if (Number.isInteger(area?.[2])) nextRow = Math.max(nextRow, area[2]);
  }
  const rules = [`[data-section] { --agility-cols: ${cols}; }`];
  for (const [index, block] of section.blocks.entries()) {
    const place = Object.hasOwn(places, block.id) ? places[block.id] : undefined;
    let area = place?.area;
    if (!Array.isArray(area) || area.length !== 4 || !area.every(Number.isInteger)) {
      area = [nextRow, 1, nextRow + 1, cols + 1];
      nextRow += 1;
    }
    const [top, left, bottom, right] = area;
    const selector = `[data-section] > :nth-child(${index + 1})`;
    const z = Number.isInteger(place?.z) ? place.z : 'auto';
    rules.push(`${selector} { grid-area: ${top} / ${left} / ${bottom} / ${right}; z-index: ${z}; }`);
    const crop = figureCropStyle(place, block);
    if (crop && (block.type === 'figure' || block.type === 'image'))
      rules.push(`${selector} > :is(img[data-block], img.live-image-size) { ${crop} }`);
  }
  return rules.join('\n');
}

/**
 * The frames by the page's own text, for this page and /live (dev-live-page.mjs): Wide from 48em of body, 768 px at
 * 16 px text, as the canvas's frameAt. A container query's em is the body's text; a media query's never sees a page
 * style. The queries name the body (page), so the section's word-fit container (prose.js) can't answer them for its
 * blocks. A browser without container queries keeps the 768 px media rules, so its readers still get a layout.
 * @param {string} compact @param {string} wide the two frames' rules
 */
export const framesByText = (compact, wide) => ['body { container-type: inline-size; container-name: page; }',
  `@container page (width < ${SITE_BREAKPOINT.em}em) {\n${compact}\n}`,
  `@container page (width >= ${SITE_BREAKPOINT.em}em) {\n${wide}\n}`,
  '@supports not (container-type: inline-size) {',
  `@media not all and (min-width: ${SITE_BREAKPOINT.px}px) {\n${compact}\n}`,
  `@media (min-width: ${SITE_BREAKPOINT.px}px) {\n${wide}\n}`, '}'].join('\n');

/**
 * Geometry matches the canvas border box at the same width and origin, with matching BarkUI tokens and frame.
 * Measurement markers are on [data-section] and [data-block]. A figure's hidden sizing image and flowing
 * caption contribute the intrinsic height used by the editor.
 * @param {Section} section @param {CssOptions} [options]
 */
export function renderLiveCss(section, { frame } = {}) {
  const row = tokenVar(section.layout.grid.row, 'row-m');
  const gap = tokenVar(section.layout.grid.gap, 'gap-m');
  const padding = sectionPadding(section);
  const inset = padding ? ` padding-inline: ${padding};` : '';
  const article = articleColumn(section);
  const body = article ? '' : ':root[data-skin="neutral"] { --agility-type-body: 1rem; }';
  const tracks = article ? `calc(${row} / 8); row-gap: 0px; ${ARTICLE_WORDS}` : `${row};`;
  const tokens = `[data-section] { --agility-row: ${tracks} --agility-gap: ${gap};${inset} }`;
  const frames = frame ? frameCss(section, frame)
    : framesByText(frameCss(section, 'compact').replace(/^/gm, '  '), frameCss(section, 'wide').replace(/^/gm, '  '));
  return [BASE_CSS, body, tokens, frames, ''].join('\n');
}

/**
 * Emits document-order markers for the judge. H1–H6 expose heading level and text, IMG exposes alt, and P/A
 * expose text. The live stylesheet link must serve renderLiveCss for this section and the intended frame option.
 * @param {Section} section @param {HtmlOptions} [options]
 */
export function renderLiveHtml(section, { cssHrefs = DEFAULT_CSS, title, lang = 'en' } = {}) {
  const id = escapeHtml(section.id);
  const article = articleColumn(section);
  const heading = section.blocks.find((block) => block.type === 'heading');
  const pageTitle = escapeHtml(title ?? section.title ?? (heading && headingWords(heading)) ?? section.id);
  const sheets = cssHrefs.map((href) => safeUrl(href, /^https?:\/\//i)).filter(Boolean);
  return [
    '<!doctype html>',
    `<html lang="${escapeHtml(lang)}" data-skin="neutral" data-color-scheme="system">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="color-scheme" content="light dark">',
    `<title>${pageTitle}</title>`,
    ...sheets.map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`),
    '</head>',
    '<body>',
    '<main>',
    `<section id="${id}" data-section="${id}">`,
    ...section.blocks.map(b => renderBlock(b, article)),
    '</section>',
    '</main>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}
