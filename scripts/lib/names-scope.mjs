// Ported from fluid-editor@7ad69c00e85dc80323fa14896e551b712e2c337e scripts/check-names.mjs
// Adapted: only its scope walker (freeNames), as a helper of scripts/checks/names.mjs; lines reflowed to 120.
// The names a parsed program (an acorn ESTree) reads that none of its own scopes declare, and its top scope's names.
// Each declaration goes in its scope (var, let, const, function and class names, parameters, catch parameters,
// destructuring, imports; a function or var is seen from anywhere in its scope, as hoisting has it), then every
// identifier reference resolves up the scope chain. Not references: property names (a.b, { b: 1 }, class fields and
// methods), labels, import/export aliases, and the operand of typeof (how code asks whether a global is there).
export function freeNames(ast) {
  // Scopes: the module, each function (its parameters and var), each block, catch clause, loop head and class.
  const scope = (parent, fn = false) => ({ names: new Set(), parent, fn });
  const refs = [];
  const fnScope = (s) => { while (!s.fn) s = s.parent; return s; };
  // A binding pattern: each name it binds goes into `into`; a default value or a computed key is read in `s`.
  const bind = (p, into, s) => {
    if (!p) return;
    switch (p.type) {
      case 'Identifier': into.names.add(p.name); break;
      case 'ObjectPattern':
        for (const q of p.properties) {
          if (q.type === 'RestElement') bind(q.argument, into, s);
          else { if (q.computed) visit(q.key, s); bind(q.value, into, s); }
        }
        break;
      case 'ArrayPattern': for (const q of p.elements) bind(q, into, s); break;
      case 'RestElement': bind(p.argument, into, s); break;
      case 'AssignmentPattern': bind(p.left, into, s); visit(p.right, s); break;
      default: visit(p, s); // a member expression target (for (a.b of c)) is an expression
    }
  };
  // An assignment target that declares nothing ([a, b] = c, ({ a } = c), for (a of c)): its names are references.
  const target = (p, s) => {
    if (!p) return;
    switch (p.type) {
      case 'ObjectPattern':
        for (const q of p.properties) {
          if (q.type === 'RestElement') target(q.argument, s);
          else { if (q.computed) visit(q.key, s); target(q.value, s); }
        }
        break;
      case 'ArrayPattern': for (const q of p.elements) target(q, s); break;
      case 'RestElement': target(p.argument, s); break;
      case 'AssignmentPattern': target(p.left, s); visit(p.right, s); break;
      default: visit(p, s);
    }
  };
  // given: for a function called where it is written ((function (a, b = x) {})(1, 2)), the parameters a value is
  // passed for: their defaults never run, so what they name is not read.
  const fn = (node, s, given = null) => {
    const f = scope(s, true);
    if (node.type === 'FunctionExpression' && node.id) f.names.add(node.id.name); // it sees its own name
    if (node.type !== 'ArrowFunctionExpression') f.names.add('arguments');
    node.params.forEach((p, i) => bind(given?.has(i) && p.type === 'AssignmentPattern' ? p.left : p, f, f));
    if (node.body.type === 'BlockStatement') for (const st of node.body.body) visit(st, f);
    else visit(node.body, f);
  };
  const children = (node, s) => {
    for (const k in node) {
      if (k === 'type' || k === 'loc' || k === 'start' || k === 'end') continue;
      const v = node[k];
      if (Array.isArray(v)) { for (const c of v) if (c && typeof c.type === 'string') visit(c, s); }
      else if (v && typeof v.type === 'string') visit(v, s);
    }
  };
  function visit(node, s) {
    if (!node) return;
    switch (node.type) {
      case 'Identifier': refs.push({ node, s }); return;
      case 'PrivateIdentifier': case 'Literal': case 'MetaProperty': case 'ThisExpression': case 'Super':
      case 'TemplateElement': case 'BreakStatement': case 'ContinueStatement': case 'DebuggerStatement':
      case 'EmptyStatement': case 'ExportAllDeclaration': return;
      case 'MemberExpression': visit(node.object, s); if (node.computed) visit(node.property, s); return;
      // { a: x } and shorthand { x }: x is read
      case 'Property': if (node.computed) visit(node.key, s); visit(node.value, s); return;
      case 'MethodDefinition': case 'PropertyDefinition':
        if (node.computed) visit(node.key, s);
        if (node.value) visit(node.value, scope(s, true));
        return;
      case 'LabeledStatement': visit(node.body, s); return;
      case 'UnaryExpression':
        if (node.operator === 'typeof' && node.argument.type === 'Identifier') return;
        visit(node.argument, s);
        return;
      case 'ImportDeclaration': for (const sp of node.specifiers) s.names.add(sp.local.name); return;
      case 'ExportNamedDeclaration':
        if (node.declaration) visit(node.declaration, s);
        else if (!node.source) for (const sp of node.specifiers) visit(sp.local, s); // export { a as b }: a is read
        return;
      case 'ExportDefaultDeclaration': visit(node.declaration, s); return;
      case 'VariableDeclaration': {
        const into = node.kind === 'var' ? fnScope(s) : s;
        for (const d of node.declarations) { bind(d.id, into, s); visit(d.init, s); }
        return;
      }
      case 'FunctionDeclaration': if (node.id) s.names.add(node.id.name); fn(node, s); return;
      case 'FunctionExpression': case 'ArrowFunctionExpression': fn(node, s); return;
      case 'CallExpression': {
        const c = node.callee;
        if (c.type !== 'FunctionExpression' && c.type !== 'ArrowFunctionExpression') { children(node, s); return; }
        const given = new Set();
        for (const [i, a] of node.arguments.entries()) {
          if (a.type === 'SpreadElement') break;
          if (!(a.type === 'Identifier' && a.name === 'undefined')) given.add(i);
        }
        fn(c, s, given);
        for (const a of node.arguments) visit(a, s);
        return;
      }
      case 'ClassDeclaration': case 'ClassExpression': {
        if (node.id && node.type === 'ClassDeclaration') s.names.add(node.id.name);
        const c = scope(s);
        if (node.id) c.names.add(node.id.name);
        visit(node.superClass, s);
        for (const el of node.body.body) {
          if (el.type === 'StaticBlock') visit({ type: 'BlockStatement', body: el.body }, scope(c, true));
          else visit(el, c);
        }
        return;
      }
      case 'CatchClause': { const c = scope(s); bind(node.param, c, c); visit(node.body, c); return; }
      case 'BlockStatement': case 'StaticBlock': case 'SwitchStatement': case 'ForStatement':
        children(node, scope(s));
        return;
      case 'ForInStatement': case 'ForOfStatement': {
        const f = scope(s);
        if (node.left.type === 'VariableDeclaration') visit(node.left, f); else target(node.left, f);
        visit(node.right, f); visit(node.body, f);
        return;
      }
      case 'AssignmentExpression': target(node.left, s); visit(node.right, s); return;
      default: children(node, s);
    }
  }
  const top = scope(null, true);
  for (const st of ast.body) visit(st, top);
  // Every declaration is in place now, so a name declared below its use (hoisting) resolves.
  const free = [];
  for (const { node, s } of refs) {
    let at = s;
    while (at && !at.names.has(node.name)) at = at.parent;
    if (!at) free.push(node);
  }
  return { free, top: top.names, refs: refs.length };
}
