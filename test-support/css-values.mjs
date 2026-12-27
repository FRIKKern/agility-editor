// What a CSS value comes to when an app has set some of the tokens in it. For the values this repository writes itself:
// var() and light-dark(), one inside another, and nothing else is worked out.

/** The arguments of the first `name(` in `value`, split at its commas, and where it stands. @param {string} value
 * @param {string} name */
function call(value, name) {
  const from = value.indexOf(`${name}(`);
  if (from < 0) return null;
  const parts = [''];
  let at = from + name.length + 1;
  for (let depth = 1; at < value.length; at++) {
    const letter = value[at];
    depth += letter === '(' ? 1 : letter === ')' ? -1 : 0;
    if (!depth) return { from, to: at + 1, parts: parts.map((part) => part.trim()) };
    if (letter === ',' && depth === 1) parts.push(''); else parts[parts.length - 1] += letter;
  }
  throw new Error(`no end of ${name}( in ${value}`);
}

/** A token that isn't set and has no other value stays as it is written.
 * @param {string} value @param {Record<string, string>} tokens @param {'light' | 'dark'} scheme @returns {string} */
export function cssValue(value, tokens, scheme) {
  const pair = call(value, 'light-dark'), token = call(value, 'var');
  const own = pair && (!token || pair.from < token.from), found = own ? pair : token;
  if (!found) return value;
  const [first, ...rest] = found.parts;
  const put = own ? found.parts[scheme === 'light' ? 0 : 1] : tokens[first] ?? (rest.length ? rest.join(', ') : null);
  const before = value.slice(0, found.from), after = cssValue(value.slice(found.to), tokens, scheme);
  return put === null ? `${before}<${first}>${after}` : before + cssValue(put, tokens, scheme) + after;
}
