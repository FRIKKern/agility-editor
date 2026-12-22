// The names Web and the editor give the types only PortableDoc draws, where the type's own word says little. Terminal
// and Email keep block-type-name.js, which names any other type here too.
import { typeName } from './block-type-name.js';

/** @type {Readonly<Record<string, string>>} */
const NAMES = Object.freeze(Object.assign(Object.create(null), {
  'api-endpoint': 'API endpoint', asciicast: 'Terminal recording', blockquote: 'Quote', 'code-tabs': 'Code tabs',
  diff: 'Code change', duel: 'Comparison', filetree: 'File tree', footnote: 'Footnotes', 'gauge-list': 'Gauges',
  ingress: 'Lead paragraph', lineage: 'Timeline', stage: 'Step', stat: 'Key figure', 'stat-grid': 'Key figures',
  stats: 'Key figures', toc: 'Contents',
}));

/** @param {unknown} type */
export const olderName = (type) => typeof type === 'string' && NAMES[type] || typeName(type);
