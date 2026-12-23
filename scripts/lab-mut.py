import subprocess,re,os
A='test/no-letter-lost.test.mjs'; B='test/write-on-below.test.mjs'; C='test/field-under-press.test.mjs'
P='src/chrome/block-inspector-place.js'
M=[('8 gone at another block',P,"      if (author) leave();\n","",A),
('8 under the press',P,"if (!canvas || !afterPress(canvas, go, 'words')) go();","go();",A),
('a choice under the press','src/chrome/block-inspector-press.js',"const waiting = !!unfinished() && waits(","const waiting = false && waits(",A),
('a field under the press','src/chrome/block-inspector-press.js',"  const waiting = waits(doc, () => {\n    if (panel) panel.held","  const waiting = false && waits(doc, () => {\n    if (panel) panel.held",A),
('an old page, a field','src/chrome/block-inspector-press.js',"if (panel?.page() === page) run();","run();",C),
('an old page, another block','src/chrome/block-inspector-press.js',"panel.show(panel.page() === page);","panel.show(true);",C),
('an old page, Layout',P,"      if (told.page() !== page) return;\n","",A),
('the same words','src/chrome/block-inspector-press.js',"panel.held && id === block && meet(","false && meet(",C),
('a step waits','src/chrome/standalone-history.js',"return !!canvas && afterPress(canvas, () => { if","return false && afterPress(canvas, () => { if",C),
('a key ends it','src/canvas/press-on.js',"target === doc.defaultView : menu)","target === doc.defaultView : true)",C),
('8 Undo does not ask',P,"    if (!left) return step();\n    told.waits","    return step();\n    told.waits",A),
('8 another step says nothing',P,"if (typed && !typed.stand())","if (false)",A),
('8 applied to a new page',P,"const sync = (author = false) =>","const sync = (author = true) =>",A),
('said once only','src/chrome/fields-said.js',"(history && gone.size)","false",A),
('gone at a letter','src/chrome/fields-said.js',"const over = () => { if (waits) { waits = ''; show(); } };","const over = () => { waits = ''; gone.clear(); show(); };",A),
('Undo chooses','src/chrome/fields-said.js',"if (stepping || !(","if (!(",A),
('read twice','src/element/canvas-input.js'," || fieldsWait(canvas.parentElement)","",A),
('locked','src/chrome/words-gone.js',"locked(editor) ? null : finish()","finish()",A),
('a save counts as a lock, Layout',P,"readOnly() ? null : finish()","editor.readOnly ? null : finish()",A),
('a save counts as a lock','src/chrome/words-gone.js',"locked(editor) ? null : finish()","editor.readOnly ? null : finish()",A),
('nothing comes back','src/chrome/block-inspector-kept.js',"drafts.set(kept.block.id, kept);","",A),
('not at once','src/chrome/block-inspector.js',"drafts.has(block?.id) || ","",A),
('waits after Escape','src/chrome/fields-said.js',"&& keyCode !== 229) over();","&& keyCode !== 229) void 0;",A),
('caret','src/chrome/standalone-conflict.js',"doc.activeElement?.matches?.(WRITES)","doc.activeElement?.closest?.('[data-slot=agility-text]')",A),
('caption','src/element/say-letters.js',"    if (key === ' ' && !writes) return;\n","    if (key === ' ' && !writes) { closed.delete(canvas); return; }\n",B),
('19a Undo goes on','src/chrome/words-gone.js',"    if (left) return false;\n","",A),
('19b kept words come back','src/chrome/block-inspector-kept.js',"for (const [id] of all) drafts.delete(id);","",A)]
bad=0
for name,f,a,b,t in M:
    s=open(f).read(); assert s.count(a)==1,(name,s.count(a))
    try:
        open(f,'w').write(s.replace(a,b))
        o=subprocess.run(['node','--max-old-space-size=2048','--test','--test-reporter=tap',t],capture_output=True,text=True).stdout
    finally: open(f,'w').write(s)
    red=re.findall(r'^not ok \d+ - (.*)$',o,re.M); bad+=not red; print(name,'=>',red or 'GREEN',flush=True)

raise SystemExit(bad)
