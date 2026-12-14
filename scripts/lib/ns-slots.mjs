// The createElementNS half of chrome-elements (scripts/checks/chrome-elements.mjs): a native control made in script is
// a UI SDK slot only when its own binding is slotted and put in a ui-* part. Read on the parsed source (TypeScript's
// parser, as no-colour reads literals), so a brace in a regex or template, or a shadowed name, cannot fool it.
import ts from 'typescript';

// A createElementNS control is read on the parsed source, each name resolved to its declaration by scope (parameters,
// for…of and catch bindings, block let and const, var, function and class names, imports). It passes only when it is
// held by a const (or a let never written: compound and destructuring assignment count), that binding itself is given
// data-slot (.dataset.slot = … or .setAttribute('data-slot', …)), and every append, appendChild, prepend or
// replaceChildren it is passed to, itself and at least one, is called on a const made by createElement('ui-…') and
// never written. Whatever it cannot resolve fails.
const NATIVE = new Set(['button', 'input', 'select', 'textarea']);
const PUT = new Set(['append', 'appendChild', 'prepend', 'replaceChildren']);
const MOVE = new Set([...PUT, 'insertBefore', 'before', 'after', 'replaceWith', 'insertAdjacentElement']);
const { SyntaxKind: K, NodeFlags: F } = ts;
/** @param {ts.Node | undefined} n */
const bare = (n) => {
  while (n && (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n))) n = n.expression;
  return n;
};
/** @param {ts.Node | undefined} n */
const lit = (n) => (n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) ? n.text : undefined);
/** @param {ts.Expression} e */
const called = (e) => (ts.isPropertyAccessExpression(e) ? e.name.text : ts.isIdentifier(e) ? e.text : '');

/** @param {string} f @param {string} text */
export function nsSlots(f, text) {
  const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  /** @type {Map<ts.Node, Map<string, ts.Identifier>>} */ const scopes = new Map();
  /** @param {ts.Node} scope @param {ts.BindingName} name */
  const add = (scope, name) => {
    if (ts.isIdentifier(name)) scopes.set(scope, (scopes.get(scope) ?? new Map()).set(name.text, name));
    else for (const e of name.elements) if (!ts.isOmittedExpression(e)) add(scope, e.name);
  };
  /** @param {ts.Node} n */
  const fn = (n) => ts.findAncestor(n.parent, (p) => ts.isFunctionLike(p) || ts.isSourceFile(p)) ?? sf;
  /** @type {ts.Identifier[]} */ const ids = [];
  /** @type {ts.CallExpression[]} */ const calls = [];
  /** @param {ts.Node} n */
  const visit = (n) => {
    if (ts.isVariableDeclarationList(n)) {
      const scope = n.flags & F.BlockScoped ? (ts.isVariableStatement(n.parent) ? n.parent.parent : n.parent) : fn(n);
      for (const d of n.declarations) add(scope, d.name);
    } else if (ts.isParameter(n) || ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n)) {
      if (n.name) add(n.parent, n.name);
    } else if ((ts.isFunctionExpression(n) || ts.isClassExpression(n)) && n.name) add(n, n.name);
    else if ((ts.isImportClause(n) || ts.isImportSpecifier(n) || ts.isNamespaceImport(n)) && n.name) add(sf, n.name);
    else if (ts.isCatchClause(n) && n.variableDeclaration) add(n, n.variableDeclaration.name);
    if (ts.isIdentifier(n)) ids.push(n);
    if (ts.isCallExpression(n) && called(n.expression) === 'createElementNS') calls.push(n);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  /** @param {ts.Identifier} id */
  const resolve = (id) => {
    for (let p = id.parent; p; p = p.parent) if (scopes.get(p)?.get(id.text)) return scopes.get(p)?.get(id.text);
  };
  /** @type {Map<ts.Identifier, ts.Identifier[]>} */ const refs = new Map();
  for (const id of ids) {
    const p = /** @type {ts.Node & { name?: ts.Node }} */ (id.parent);
    const d = (ts.isShorthandPropertyAssignment(p) || p.name !== id) && resolve(id);
    if (d) refs.set(d, [...refs.get(d) ?? [], id]);
  }
  /** @param {ts.Node} n */
  const written = (n) => {
    for (let p = n.parent; ; n = p, p = p.parent) {
      if (ts.isBinaryExpression(p)) {
        const op = p.operatorToken.kind;
        return p.left === n && op >= K.FirstAssignment && op <= K.LastAssignment;
      }
      if (ts.isPrefixUnaryExpression(p) || ts.isPostfixUnaryExpression(p)) {
        return p.operator === K.PlusPlusToken || p.operator === K.MinusMinusToken;
      }
      if (ts.isForOfStatement(p) || ts.isForInStatement(p)) return p.initializer === n;
      const pattern = ts.isArrayLiteralExpression(p) || ts.isObjectLiteralExpression(p) || ts.isSpreadElement(p)
        || ts.isSpreadAssignment(p) || ts.isShorthandPropertyAssignment(p) || ts.isParenthesizedExpression(p)
        || (ts.isPropertyAssignment(p) && p.initializer === n);
      if (!pattern) return false;
    }
  };
  /** The declaration a name is held by, when it is a const, or a let never written. @param {ts.Node | undefined} d */
  const fixed = (d, letOk = true) => {
    const v = d?.parent, list = v?.parent;
    if (!d || !v || !list || !ts.isVariableDeclaration(v) || v.name !== d) return undefined;
    const kind = list.flags & F.Const ? 'const' : list.flags & F.Let && letOk ? 'let' : '';
    return kind && !(refs.get(/** @type {ts.Identifier} */ (d)) ?? []).some(written) ? v : undefined;
  };
  /** @param {ts.Identifier} r */
  const slotted = (r) => {
    const p = r.parent, q = p.parent, a = q.parent;
    if (!ts.isPropertyAccessExpression(p) || p.expression !== r) return false;
    if (p.name.text === 'setAttribute') return ts.isCallExpression(q) && q.expression === p
      && lit(q.arguments[0]) === 'data-slot';
    return p.name.text === 'dataset' && ts.isPropertyAccessExpression(q) && q.expression === p
      && q.name.text === 'slot' && ts.isBinaryExpression(a) && a.left === q && a.operatorToken.kind === K.EqualsToken;
  };
  /** @param {ts.CallExpression} c */
  const uiHost = (c) => {
    const host = ts.isPropertyAccessExpression(c.expression) && PUT.has(c.expression.name.text)
      && c.expression.expression;
    const v = host && ts.isIdentifier(host) ? fixed(resolve(host), false) : undefined;
    const made = bare(v?.initializer);
    const tag = made && ts.isCallExpression(made) && called(made.expression) === 'createElement' && made.arguments[0];
    const text = tag && (ts.isTemplateExpression(tag) ? tag.head.text : lit(tag));
    return Boolean(text?.startsWith('ui-'));
  };
  const out = [];
  for (const c of calls) {
    const at = `${f}:${sf.getLineAndCharacterOfPosition(c.getStart(sf)).line + 1}`;
    const tag = lit(c.arguments[1])?.toLowerCase();
    if (tag === undefined) out.push(`${at}: a createElementNS whose tag is not a literal`);
    if (!tag || !NATIVE.has(tag)) continue;
    let p = c.parent;
    while (bare(p) !== p) p = p.parent;
    const v = ts.isVariableDeclaration(p) && bare(p.initializer) === c ? fixed(p.name) : undefined;
    const uses = v ? refs.get(/** @type {ts.Identifier} */ (v.name)) ?? [] : [];
    const moves = uses.flatMap((r) => (ts.isCallExpression(r.parent) && r.parent.arguments.includes(r)
      && MOVE.has(called(r.parent.expression)) ? [r.parent] : []));
    if (!uses.some(slotted)) out.push(`${at}: a native ${tag} made by createElementNS that is not a UI SDK slot`);
    else if (!moves.length || !moves.every(uiHost)) {
      out.push(`${at}: a native ${tag} slot made by createElementNS that is not put in a ui-* part`);
    }
  }
  return out;
}
