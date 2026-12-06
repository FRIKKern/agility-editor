// A parser for the one YAML style this repo's workflows may use, and nothing more: block mappings with plain ASCII
// keys, block sequences, plain or quoted scalars without escapes, flow sequences of scalars, and literal (|) block
// scalars. Anything else (flow mappings, anchors, aliases, tags, escapes, quoted keys, folded or plain multi-line
// scalars, tabs) is an error with its line number, so a check never has to guess what YAML would make of it.

const KEY = /^([A-Za-z_][A-Za-z0-9_-]*):(?: +(.*))?$/;
const PLAIN = /^[^\s{}[\]&*!%@`'"|>#,][^#]*$/;

function scalar(raw, n) {
  const v = raw.replace(/\s+#.*$/, '').trim();
  if (v === '') return null;
  if (v.startsWith("'")) {
    if (!/^'(?:[^']|'')*'$/.test(v)) throw new Error(`line ${n}: unclosed single-quoted scalar`);
    return v.slice(1, -1).replace(/''/g, "'");
  }
  if (v.startsWith('"')) {
    if (!/^"[^"\\]*"$/.test(v)) throw new Error(`line ${n}: double-quoted scalars may not hold escapes`);
    return v.slice(1, -1);
  }
  if (v.startsWith('[')) {
    if (!/^\[[^[\]{}]*\]$/.test(v)) throw new Error(`line ${n}: only flat flow sequences of scalars are allowed`);
    const inner = v.slice(1, -1).trim();
    return inner ? inner.split(',').map((x) => scalar(x, n)) : [];
  }
  if (!PLAIN.test(v) || /^[?-] |^[?-]$|: |:$/.test(v)) {
    throw new Error(`line ${n}: unsupported scalar ${JSON.stringify(v.slice(0, 40))}`);
  }
  return v;
}

export function parse(text) {
  if (/\t/.test(text)) throw new Error('tabs are not allowed');
  const lines = text.split('\n').map((s, i) => ({ s, n: i + 1, ind: s.match(/^ */)[0].length }));
  let i = 0;
  const skip = () => { while (i < lines.length && (!lines[i].s.trim() || /^\s*#/.test(lines[i].s))) i++; };

  function block(ind) {
    skip();
    if (i >= lines.length || lines[i].ind < ind) return null;
    if (lines[i].ind !== ind) throw new Error(`line ${lines[i].n}: unexpected indentation`);
    return lines[i].s.slice(ind).startsWith('- ') || lines[i].s.slice(ind) === '-' ? seq(ind) : map(ind);
  }
  function value(rest, ind, n) {
    if (rest === undefined || rest === '' || /^#/.test(rest)) {
      i++;
      skip();
      return i < lines.length && lines[i].ind > ind ? block(lines[i].ind) : null;
    }
    if (/^\|-?\s*(#.*)?$/.test(rest)) {
      const out = [];
      i++;
      while (i < lines.length && (!lines[i].s.trim() || lines[i].ind > ind)) out.push(lines[i++].s);
      return out.join('\n').replace(/\s+$/, '');
    }
    if (/^>/.test(rest)) throw new Error(`line ${n}: folded scalars are not allowed`);
    const v = scalar(rest, n);
    i++;
    skip();
    if (i < lines.length && lines[i].ind > ind) {
      throw new Error(`line ${lines[i].n}: a plain scalar may not continue on the next line`);
    }
    return v;
  }
  function map(ind) {
    const out = {};
    for (;;) {
      skip();
      if (i >= lines.length || lines[i].ind < ind) return out;
      const { s, n } = lines[i];
      if (lines[i].ind !== ind) throw new Error(`line ${n}: unexpected indentation`);
      const m = s.slice(ind).match(KEY);
      if (!m) throw new Error(`line ${n}: not a plain block mapping key: ${JSON.stringify(s.trim().slice(0, 40))}`);
      if (m[1] in out) throw new Error(`line ${n}: duplicate key ${m[1]}`);
      out[m[1]] = value(m[2], ind, n);
    }
  }
  function seq(ind) {
    const out = [];
    for (;;) {
      skip();
      if (i >= lines.length || lines[i].ind < ind) return out;
      const { s, n } = lines[i];
      if (lines[i].ind !== ind || !s.slice(ind).startsWith('-')) return out;
      if (!/^- \S|^-$/.test(s.slice(ind))) throw new Error(`line ${n}: a sequence item is "- " and one value`);
      const rest = s.slice(ind + 2);
      if (KEY.test(rest)) {          // "- key: v" opens a mapping at ind + 2
        lines[i] = { s: ' '.repeat(ind + 2) + rest, n, ind: ind + 2 };
        out.push(map(ind + 2));
      } else out.push(value(rest, ind, n));
    }
  }
  const doc = block(0);
  skip();
  if (i < lines.length) throw new Error(`line ${lines[i].n}: unexpected content`);
  return doc;
}
