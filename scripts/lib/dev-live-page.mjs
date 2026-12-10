import {
  canvasLabel, displayBlock, effectiveFrame, figureHtml, formHtml, proseHtml, resolvePlaces, tokenVar,
} from '../../src/canvas/grid.js';
import { actionHref } from '../../src/canvas/action.js';
import { boundField, figureSource, readerGap, shortFieldTitle } from '../../src/model/bound-display.js';
import { assetDocument, escapeHtml, safePageUrl } from './barkui-serve.mjs';

export const BREAKPOINT = 768;

// The published grid keeps its lines. Margins space the blocks while empty tracks collapse.
export const LIVE_CSS = `
main[data-live] {
  --agility-unit: var(--ui-spacing, 0.25rem);
  --agility-gap-s: calc(var(--agility-unit) * 2);
  --agility-gap-m: calc(var(--agility-unit) * 4);
  --agility-gap-l: calc(var(--agility-unit) * 6);
  padding: calc(var(--agility-unit) * 3);
}
main[data-live] [data-slot=agility-canvas] {
  isolation: isolate;
  display: grid;
  grid-template-columns: repeat(var(--agility-cols), minmax(0, 1fr));
  grid-auto-rows: auto;
  align-items: start;
  column-gap: var(--agility-gap, var(--agility-gap-m));
  padding: var(--agility-gap-s);
}
main[data-live] [data-slot=agility-block] {
  min-width: 0;
  padding-inline: calc(var(--agility-unit) * 3);
  overflow-wrap: anywhere;
}
main[data-live] [data-slot=agility-block]:has(> :first-child:not(:empty)) {
  margin-block-end: var(--agility-gap, var(--agility-gap-m));
}
main[data-live] [data-slot=agility-block] > :first-child { margin-block: 0; }
main[data-live] a[data-slot=agility-action] {
  display: block;
  width: fit-content;
  max-width: 100%;
  padding: var(--agility-unit) calc(var(--agility-unit) * 2);
  background: var(--ui-primary);
  color: var(--ui-primary-foreground);
}
/* Empty callouts carry their card padding inline. Both empty callouts and actions collapse here. */
main[data-live] [data-slot=agility-block] > :is(div, a):empty { padding: 0 !important; }
main[data-live] [data-slot=agility-block] img { display: block; max-width: 100%; height: auto; }
main[data-live] [role=img] { display: grid; place-items: center; aspect-ratio: 2; border: 1px dashed; }
`;

export const liveSurface = (content) => `<main data-live>${content}</main>`;

/** A block readers miss (`readerGap`: a field with no value yet, an image with no source) leaves its grid cell
 * empty, so its track collapses as an empty block's does; its placeholder is the canvas's alone.
 * @param {import('../../src/model/types.js').Block} block */
function liveBlock(block, fields) {
  if (readerGap(block, {}, fields).message) return '';
  block = displayBlock(block, {}, fields);
  const mark = `data-block="${escapeHtml(block.id)}"`;
  if (block.type === 'action') {
    const { text } = block;
    const label = typeof text === 'string' ? text : canvasLabel(block, '');
    const href = label && actionHref(block);
    const slot = `${mark} data-slot="agility-action"`;
    return href ? `<a ${slot} href="${escapeHtml(href)}">${escapeHtml(label)}</a>`
      : `<span ${slot}>${escapeHtml(label)}</span>`;
  }
  const level = headingLevel(block);
  if (level) {
    return `<h${level} ${mark}>${escapeHtml(block.heading ?? block.text ?? canvasLabel(block, ''))}</h${level}>`;
  }
  if (block.type === 'figure' || block.type === 'image') {
    return figureHtml(block, { src: safePageUrl(figureSource(block), true), mark, escape: escapeHtml });
  }
  if (block.type === 'form') return formHtml(block, { mark, escape: escapeHtml });
  return proseHtml(block, { mark, escape: escapeHtml, fields });
}

/** @param {import('../../src/model/types.js').Block} block */
function headingLevel(block) {
  if (block.type === 'action' || (block.type !== 'heading' && typeof block.heading !== 'string')) return;
  const raw = typeof block.level === 'number' ? block.level : 2;
  return Math.min(6, Math.max(1, Math.round(raw)));
}

/**
 * Explain a measured heading skip when an omitted heading could have supplied the first missing level.
 * @param {{ section: import('../../src/model/types.js').Section,
 *   fields?: import('../../src/model/bound-display.js').FieldTitles }} draft
 * @param {{ id: string, kind: string, level?: number }[]} measured @param {boolean} explainSkips
 */
export function readerProofNotes({ section, fields }, measured, explainSkips) {
  const levels = new Map(measured.filter(({ kind }) => kind === 'heading').map(({ id, level }) => [id, level]));
  const headingWarnings = [];
  let omitted = 0, previous = 0, missing = '';
  for (const block of section.blocks) {
    if (readerGap(block, {}, fields).message) {
      omitted++;
      if (explainSkips && !missing && headingLevel(block) === previous + 1) {
        missing = shortFieldTitle(boundField(block), fields);
      }
    } else if (levels.has(block.id)) {
      const level = levels.get(block.id);
      if (missing && level > previous + 1) {
        const jump = previous ? `jump from level ${previous} to level ${level}` : `start at level ${level}`;
        headingWarnings.push(`${missing} has no value yet, so readers' headings ${jump}. Give it a fallback.`);
      }
      previous = level;
      missing = '';
    }
  }
  return { omitted, headingWarnings };
}

/** @param {import('../../src/model/types.js').Section} section */
function frameCss(section, frameName) {
  const frame = section.layout.frames[effectiveFrame(section, frameName)];
  const places = resolvePlaces(section, frameName);
  let next = Math.max(1, ...Object.values(places).map(({ area }) => area[2]));
  const rules = section.blocks.map(({ id }, i) => {
    const place = Object.hasOwn(places, id) ? places[id] : undefined;
    const [r0, c0, r1, c1] = place?.area ?? [next, 1, ++next, frame.cols + 1];
    const item = `.canvas > :nth-child(${i + 1})`;
    const focal = (place?.focal ?? [0.5, 0.5]).map((value) => `${Math.round(value * 100)}%`).join(' ');
    return `${item}{grid-area:${r0}/${c0}/${r1}/${c1};z-index:${place?.z ?? 'auto'}}` +
      `${item} img{object-position:${focal}}`;
  });
  return `.canvas{--agility-cols:${frame.cols}}\n${rules.join('\n')}`;
}

export function renderLive({ section, fields }, frame, links) {
  const layout = frame === 'compact' || frame === 'wide' ? frameCss(section, frame)
    : `${frameCss(section, 'compact')}\n@media (min-width:${BREAKPOINT}px){${frameCss(section, 'wide')}}`;
  const style = `${LIVE_CSS}
.canvas { --agility-gap: ${tokenVar(section.layout.grid.gap, 'gap-m')}; }
${layout}`;
  const id = escapeHtml(section.id);
  const blocks = section.blocks.map((block) => `<div data-slot="agility-block">${liveBlock(block, fields)}</div>`)
    .join('\n');
  const body = `<section data-section="${id}" data-slot="agility-canvas" id="${id}" class="canvas">
${blocks}
</section>`;
  return assetDocument(liveSurface(body), { css: style, links });
}
