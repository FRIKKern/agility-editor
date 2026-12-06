// JS with its comments blanked out, so an apostrophe in a comment cannot shift the string literals after it.
export function code(text) {
  let out = '', quote = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], next = text[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') { out += next ?? ''; i++; } else if (c === quote) quote = null;
    } else if (c === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end < 0 ? text.length : end + 2;
      out += ' ' + text.slice(i, stop).replace(/[^\n]/g, ''); // keep the comment's line breaks
      i = stop - 1;
    } else {
      if (c === "'" || c === '"' || c === '`') quote = c;
      out += c;
    }
  }
  return out;
}
