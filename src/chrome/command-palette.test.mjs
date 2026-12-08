import { deepEqual, equal } from 'node:assert/strict'
import { test } from 'node:test'
import { createCommandPalette } from './command-palette.js'

const EMAIL = 'Switch to Email', COMPARE = 'Compare preview stages', TUI = 'Switch to TUI'
const TURN = 'Turn into', NEW = 'New field', BIND = 'Bind to document field'

class StubElement extends EventTarget {
	capture = new EventTarget()
	attributes = new Map()
	/** @type {StubElement[]} */ children = []
	/** @type {StubElement|null} */ parentNode = null
	dataset = {}; title; ariaDescription; ariaDisabled; ariaExpanded; ariaKeyShortcuts
	id = ''; value = ''; text = ''
	/** @type {ReturnType<typeof dialogLayer>} */ api
	constructor(doc, tag) { super(); this.doc = doc; this.tag = tag; }
	addEventListener(type, listener, options) {
		super.addEventListener.call(options === true ? this.capture : this, type, listener, options)
	}
	setAttribute(name, value) { this.attributes.set(name, value); }
	attr(name) { return this.attributes.get(name) ?? null; }
	hasAttribute(name) { return this.attributes.has(name); }
	removeAttribute(name) { this.attributes.delete(name); }
	toggleAttribute(name, value) { value ? this.attributes.set(name, '') : this.attributes.delete(name); }
	get hidden() { return this.hasAttribute('hidden'); }
	set hidden(hidden) { this.toggleAttribute('hidden', hidden); }
	get textContent() { return this.text + this.children.map((child) => child.textContent).join(''); }
	set textContent(text) { this.text = text; }
	get isConnected() { return this.tag === '#document' || !!this.parentNode?.isConnected; }
	remove() {
		const siblings = this.parentNode?.children
		siblings?.splice(siblings.indexOf(this), 1); this.parentNode = null
	}
	append(node) { node.remove(); node.parentNode = this; this.children.push(node); }
	prepend(node) { this.append(node); this.children.unshift(this.children.pop()); }
	closest(tag) { return this.tag === tag ? this : this.parentNode?.closest(tag); }
	contains(node) { return this === node || !!node && this.contains(node.parentNode); }
	focus() { this.doc.activeElement = this; }
	querySelector(tag) {
		for (const child of this.children) {
			const match = child.tag === tag ? child : child.querySelector(tag)
			if (match) return match
		}
	}
}

function mount(platform = 'Linux') {
	const focus = { activeElement: null }
	const create = (tag) => new StubElement(focus, tag)
	class DOMParser {
		parseFromString(markup) {
			const body = create('body')
			let parent = body
			for (const [, tag, attrs, text] of markup.matchAll(/<(\/?[\w-]+)([^>]*)>|([^<]+)/g)) {
				if (!tag) parent.text += text.trim()
				else if (tag.startsWith('/')) parent = parent.parentNode
				else {
					const child = create(tag)
					for (const [, attr, value = ''] of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g))
						child.setAttribute(attr, value)
					parent.append(child)
					if (tag !== 'input') parent = child
				}
			}
			return { body: { firstElementChild: body.children[0] } }
		}
	}
	const doc = { createElement: create, importNode: (el) => el, defaultView: { navigator: { platform }, DOMParser } }
	/** @type {import('./command-palette.js').Selection[]} */ const calls = []
	const palette = createCommandPalette(/** @type {any} */ (doc), { onRunCommand: (cmd) => calls.push(cmd) })
	const root = /** @type {StubElement} */ (/** @type {any} */ (palette.root))
	const page = create('#document'), panel = root.querySelector('ui-dialog-content')
	page.append(root)
	const box = panel.querySelector('input'), list = panel.querySelector('ui-command-list')
	const status = panel.querySelector('ui-command-status')
	const item = (name) => list.children.find((node) => node.text.trim() === name)
	const trigger = root.querySelector('ui-button').children[0]
	const expanded = (open) => equal(trigger.ariaExpanded, String(open))
	const key = (key, target = box, isComposing = false) => {
		const e = Object.assign(new Event('keydown', { bubbles: true, cancelable: true }), { key, isComposing })
		Object.defineProperty(e, 'target', { value: target })
		const path = []
		for (let node = target; node; node = node.parentNode) path.push(node)
		for (const node of path.reverse()) {
			node.capture.dispatchEvent(e)
			if (e.defaultPrevented || e.cancelBubble) return e.defaultPrevented
		}
		// BarkUI cancels Escape before closing.
		const api = target.closest('ui-dialog')?.api
		if (key === 'Escape' && !isComposing && api?.isOpen()) {
			e.preventDefault()
			api.setOpen(false, 'escape-key')
		}
		return e.defaultPrevented
	}
	return { ...palette, root, page, calls, panel, list, status, box, trigger, focus, item, expanded, key,
		escape: (target = box) => key('Escape', target),
		press: (node) => node.dispatchEvent(new Event('click')),
		labels: () => list.children.filter((node) => !node.hidden).map((node) => node.text.trim()),
		active: (name = '') => equal(box.attr('aria-activedescendant'), item(name)?.id ?? null),
		type(query) { box.value = query; box.dispatchEvent(new Event('input')); },
	}
}

/** @returns {import('../core/shell-commands.js').Context} */
const editorContext = () => ({
	section: { id: 's1', blocks: [{ id: 'hero', type: 'heading', heading: 'Welcome', level: 2 }] },
	selection: { section: 's1', ids: ['hero'] },
	schema: { type: 'page', fields: [{ name: 'title', type: 'string', title: 'Title' }] },
	doc: { _rev: 'r7', title: 'Welcome' },
})

test('BarkUI controls and disabled reasons', () => {
	const p = mount()
	equal(p.panel.querySelector('ui-field-label').textContent, 'Filter commands')
	equal(p.box.attr('aria-controls'), p.list.id)
	deepEqual(p.labels(), [NEW, BIND, 'Unbind document field', TURN, COMPARE, 'Switch to Web', EMAIL,
		TUI])
	const { ariaDisabled, title, ariaDescription } = p.item(NEW)
	deepEqual([ariaDisabled, title, ariaDescription], ['true', 'Select a block first.', title])
	p.sync({ profile: 'word-doc', surface: 'web' }); p.open(); p.active()
	equal(p.status.textContent, 'No commands available.')
})

test('filters and announces empty results', () => {
	const p = mount('MacIntel')
	const shortcuts = { 'inspect-taste': 'Mod+Shift+ArrowUp', 'turn-into': null }
	p.sync({ surface: 'email', context: { shortcuts } }); p.open()
	const compare = p.item(COMPARE), kbd = compare.querySelector('kbd')
	equal(kbd.textContent, 'Shift+Cmd+Up')
	equal(compare.ariaKeyShortcuts, 'Shift+Meta+ArrowUp')
	equal(p.item(TURN).querySelector('kbd').hidden, true)
	p.type('  CMD+UP '); deepEqual(p.labels(), [COMPARE])
	p.type('inspect-taste'); equal(p.status.textContent, 'No matching commands.')
	p.type('switch')
	p.sync({ platform: 'windows', surface: 'email', context: { shortcuts } })
	equal(kbd.textContent, 'Ctrl+Shift+Up')
	p.sync({ platform: 'linux', context: { shortcuts: { 'inspect-taste': 'Meta+K' } } })
	equal(kbd.textContent, 'Super+K')
	equal(compare.ariaKeyShortcuts, 'Meta+K')
	const aliases = { Up: 'ArrowUp', Down: 'ArrowDown', Left: 'ArrowLeft', Right: 'ArrowRight',
		contextmenu: 'ContextMenu', mediaplaypause: 'MediaPlayPause', ALTGRAPH: 'AltGraph', tvinputhdmi3: 'TVInputHDMI3',
		esc: 'Escape' }
	const keys = [...Object.keys(aliases), 'CapsLock', 'PrintScreen', 'AudioVolumeUp', 'CustomKey', 'customKey']
	for (const key of keys) {
		p.sync({ context: { shortcuts: { 'new-field': `Ctrl+${key}` } } })
		equal(p.item(NEW).ariaKeyShortcuts, `Control+${aliases[key] ?? key}`)
	}
})

test('ignores clicks and keys after reparenting', () => {
	for (const move of [
		(p, row) => row.remove(), (p, row) => p.page.append(row), (p, row) => mount().list.append(row),
		(p) => p.root.remove(), (p) => p.panel.remove(), (p) => p.page.append(p.panel),
		(p) => p.list.remove(),
		(p) => { p.panel.append(p.box); return p.box; },
		(p, row) => { const nested = mount(); p.list.append(nested.root); nested.list.append(row); },
	]) {
		const p = mount(), row = p.item(EMAIL)
		p.open()
		const target = move(p, row) ?? row
		p.press(row); p.key('Enter')
		equal(p.escape(target), false); p.expanded(true); deepEqual(p.calls, [])
	}
})

function dialogLayer(root) {
	let open = false
	return {
		isOpen: () => open,
		setOpen(value, reason = '') {
			const e = new CustomEvent('openchange', { detail: {value, reason}, cancelable: true })
			if (root.dispatchEvent(e)) open = value
		},
	}
}

test('Escape ownership with an active dialog', () => {
	const p = mount(), {root, panel, list, box} = p, row = p.item(EMAIL)
	const { isOpen } = root.api = dialogLayer(root)
	p.open(); p.active(EMAIL)
	const div = new StubElement(p.focus, 'div'), part = list.parentNode
	panel.append(div); div.append(row)
	for (const target of [row, row.children[0]]) equal(p.escape(target), false)
	list.append(row); div.append(list)
	equal(p.escape(list), false); equal(isOpen(), true)
	part.append(list); equal(p.escape(row), true); equal(isOpen(), false)
	const nested = new StubElement(p.focus, 'ui-dialog')
	panel.append(nested); nested.api = dialogLayer(nested)
	p.open(); p.type('x'); nested.api.setOpen(true); nested.append(box)
	equal(p.escape(), true)
	equal(nested.api.isOpen(), false); equal(isOpen(), true)
})

test('navigates and runs enabled results', () => {
	const p = mount()
	p.sync({ context: editorContext() }); p.open(); p.active(NEW)
	for (const [key, label] of [['ArrowDown', BIND], ['ArrowDown', TURN],
		['ArrowUp', BIND], ['End', TUI], ['Home', NEW]]) {
		p.key(key); p.active(label)
	}
	p.type('switch'); p.active(EMAIL)
	p.key('ArrowUp'); p.active(TUI)
	equal(p.focus.activeElement, p.box)
	p.key('Enter')
	equal(p.calls[0].id, 'switch-surface:tui')
	p.open(); p.active(NEW)
	for (const query of ['unbind', 'missing']) {
		p.type(query); p.key('ArrowDown'); p.active(); p.key('Enter')
	}
	equal(p.calls.length, 1); p.expanded(true)
})

test('shares dialog state across entry points', () => {
	const p = mount()
	p.expanded(false); p.press(p.trigger); p.expanded(true)
	equal(p.focus.activeElement, p.box)
	p.type('missing'); p.open(); equal(p.box.value, 'missing')
	equal(p.key('Escape', p.panel, true), false); p.expanded(true)
	equal(p.escape(), true); p.expanded(false)
	equal(p.focus.activeElement, p.trigger)
	p.open(); equal(p.box.value, '')
	const closeButton = p.panel.querySelector('ui-button'), actions = closeButton.parentNode
	p.page.append(closeButton)
	p.press(closeButton.children[0])
	p.expanded(true)
	actions.append(closeButton)
	p.press(closeButton.children[0])
	equal(p.panel.hidden, true)
	p.page.append(p.trigger)
	p.press(p.trigger)
	p.expanded(false)
})

test('honors canceled dialog changes', async () => {
	const p = mount()
	const api = p.root.api = dialogLayer(p.root)
	p.press(p.trigger)
	p.expanded(true)
	api.setOpen(false, 'escape-key'); equal(api.isOpen(), true)
	p.root.addEventListener('openchange', (event) => event.preventDefault(), { once: true })
	p.press(p.item(EMAIL))
	await Promise.resolve()
	p.expanded(true)
	deepEqual(p.calls, [])
	api.setOpen(false)
	await Promise.resolve()
	p.expanded(false)
})

test('runs current command intents', () => {
	const p = mount()
	const compare = p.item(COMPARE)
	p.press(p.item(EMAIL))
	p.open()
	p.press(compare)
	p.type('field'); p.press(p.item(EMAIL))
	deepEqual(p.calls, [])
	p.type(''); p.press(p.item(EMAIL))
	deepEqual(p.calls.map((command) => command.intent), [{ kind: 'switch-surface', from: 'web', to: 'email' }])
	p.sync({ profile: 'email-composer', surface: 'email', context: { tasteStage: 2 } })
	equal(p.item(COMPARE), compare)
	p.open()
	p.press(compare)
	deepEqual(p.calls.at(-1).intent, {
		kind: 'inspect-taste', referenceSurface: 'web', surface: 'email', fromStage: 2, toStage: 1,
	})
	p.expanded(false)
})

test('passes choices and announces refusals', () => {
	const p = mount(), context = editorContext()
	p.sync({ context })
	p.open()
	p.press(p.item(BIND))
	deepEqual(p.calls[0].choices, ['title'])
	p.sync({ context, inputs: { 'bind-field': { field: 'missing' }, 'turn-into': { type: 'paragraph' } } })
	p.open()
	p.press(p.item(BIND))
	equal(p.status.textContent, 'Choose a compatible document field.')
	p.press(p.item(TURN))
	equal(p.calls[1].intent.kind, 'preview-turn-into')
	equal(p.calls[1].intent.op.ifRev, 'r7')
	p.open()
	context.readOnly = true
	p.press(p.item(NEW))
	equal(p.calls.length, 2)
	equal(p.status.textContent, 'This content is read-only.')
	p.sync({ context })
	equal(p.item(NEW).ariaDisabled, 'true')
})
