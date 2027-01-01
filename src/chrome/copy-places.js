// Copy my edit. Only compare places for the same text (word-keys.js), never a title with its body.
const BODY = ['text', 'content'], CAPTION = ['caption', 'text'], ACTION = ['text', 'label'];
/** @type {Record<string, string[]>} */
const PLACES = { __proto__: null, heading: ['heading', 'text', 'content', 'title'],
  paragraph: [...BODY, 'label'], quote: [...BODY, 'label', 'title'], callout: [...BODY, 'label'],
  'rich-text': BODY, eyebrow: BODY, pullquote: BODY, text: [...BODY, 'value'], code: ['code', 'value', ...BODY],
  image: CAPTION, figure: CAPTION, action: ACTION, button: ACTION, link: ACTION };

/** A single plain text run. A link or anything else in it stays in the copy.
 * @param {any} value */
const plain = value => Array.isArray(value) && value.length === 1 && value[0]?.type === 'text'
  && Object.keys(value[0]).length === 2 ? value[0].value ?? value[0].text : value;

/** On the copy alone. Leave different words in, unless they are an unchanged second copy of the saved words.
 * @param {any} node @param {any} was */
export function skipCopies(node, was) {
  const keys = typeof node.type === 'string' && PLACES[node.type];
  if (!keys) return;
  const first = keys.find(key => node[key] != null);
  if (!first || typeof node[first] !== 'string' || !node[first].trim()) return;
  const old = node.id && node.id === was?.id && node.type === was.type && !was.binding
    ? keys.find(key => was[key] != null) : undefined;
  /** @param {any} value @param {any} saved */
  const copy = (value, saved) => plain(value) === node[first] || (old && typeof value === 'string'
    && value === saved && value === was[old]);
  for (const key of keys) {
    if (key !== first && copy(node[key], key === old ? undefined : was?.[key])) delete node[key];
  }
  if (node.type === 'callout' && copy(node.slots?.body, was?.slots?.body)) {
    node.slots = { ...node.slots, body: undefined };
  }
}

/** A field can fill several places (binding.js). Keep the picture’s own order and any internal address.
 * @param {any} node */
export function skipProjection(node) {
  const value = node.content;
  if ((typeof value === 'string' && (value === node.text || (value === node.href && value[0] !== '#')))
    || (typeof value === 'number' && node.text === String(value))) delete node.content;
  else if (typeof value === 'string' && value === node.src) delete node.src;
  for (const key of ['src', 'alt']) {
    if (typeof value?.[key] === 'string' && value[key] === node[key]) delete node[key];
  }
}
