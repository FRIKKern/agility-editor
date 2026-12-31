import { deepEqual, equal, ok } from 'node:assert/strict'
import { after, test } from 'node:test'
import { createBarkPaletteFixture } from '../../test-support/command-palette.mjs'

const { document, mount, close } = await createBarkPaletteFixture()
after(close)

function overlay(t, id) {
	const node = document.createElement('div')
	node.id = id
	document.body.append(node)
	t.after(() => node.remove())
	return node
}

async function dialog(t, container) {
	const root = document.createElement('ui-dialog')
	const panel = document.createElement('ui-dialog-content')
	if (container) root.setAttribute('container', `#${container.id}`)
	root.append(panel)
	document.body.append(root)
	t.after(() => root.remove())
	await Promise.resolve()
	return { root, panel }
}

test('Escape bubbles from a displaced command row through its new ancestors', async (t) => {
	const p = await mount(t)
	p.open()
	const sibling = document.createElement('div')
	p.list.after(sibling)
	sibling.append(p.row)
	const seen = []
	const record = (event) => seen.push([event.currentTarget, event.defaultPrevented])
	for (const target of [p.row, sibling, document]) {
		target.addEventListener('keydown', record)
		t.after(() => target.removeEventListener('keydown', record))
	}

	equal(p.escape(p.kbd), false)
	deepEqual(seen, [[p.row, false], [sibling, false], [document, false]])
	equal(p.isOpen(), true)
	p.list.append(p.row)
	equal(p.escape(p.kbd), true)
	equal(p.isOpen(), false)
	deepEqual(p.calls, [])
})

for (const presentation of ['portal', 'sheet']) {
	test(`API open rejects a same-ID replacement of the ${presentation} container in the same turn`, async (t) => {
		const original = overlay(t, 'overlay')
		const p = await mount(t, presentation, (root) => root.setAttribute('container', '#overlay'))
		p.root.api.setOpen(true)
		const content = presentation === 'sheet' ? p.panel.parentElement : p.panel
		equal(content.parentNode, original)
		equal(p.backdrop.parentNode, original)
		const replacement = original.cloneNode(false)
		original.replaceWith(replacement)
		t.after(() => replacement.remove())
		replacement.append(p.backdrop, content)

		equal(p.key('Enter'), false)
		equal(p.escape(p.box), false)
		p.row.click()
		p.dismiss.click()
		deepEqual(p.calls, [])
		equal(p.isOpen(), true)
		await Promise.resolve()
		equal(p.key('Enter'), false)
		p.root.api.setOpen(false)
		equal(p.panel.parentNode, p.root)
		equal(p.backdrop.parentNode, p.root)

		p.root.api.setOpen(true)
		equal(p.backdrop.parentNode, replacement)
		equal(p.key('Enter'), true)
		equal(p.isOpen(), false)
		deepEqual(p.calls.map(({ id }) => id), ['switch-surface:email'])
	})
}

test('an API-opened palette can use a parent dialog portal and leaves its parent active', async (t) => {
	const container = overlay(t, 'parent-overlay')
	const outer = await dialog(t, container)
	const p = await mount(t, 'portal', () => {})
	outer.root.api.setOpen(true)
	outer.panel.append(p.root)
	p.root.api.setOpen(true)
	equal(p.panel.parentNode, container)
	equal(p.backdrop.parentNode, container)

	equal(p.escape(p.box), true)
	equal(p.isOpen(), false)
	equal(outer.root.api.isOpen(), true)
	p.root.api.setOpen(true)
	equal(p.key('Enter'), true)
	deepEqual(p.calls.map(({ id }) => id), ['switch-surface:email'])
	equal(p.isOpen(), false)
	equal(outer.root.api.isOpen(), true)
	equal(p.escape(outer.panel), true)
	equal(outer.root.api.isOpen(), false)
})

test('container changes apply to the next open while both current portal parts stay usable', async (t) => {
	const first = overlay(t, 'overlay'), second = overlay(t, 'overlay-2')
	const p = await mount(t, 'portal', (root) => root.setAttribute('container', '#overlay'))
	p.open()
	p.root.setAttribute('container', '#overlay-2')
	equal(p.panel.parentNode, first)
	equal(p.backdrop.parentNode, first)
	equal(p.escape(p.box), true)
	equal(p.isOpen(), false)
	equal(p.panel.parentNode, p.root)
	equal(p.backdrop.parentNode, p.root)

	p.open()
	equal(p.panel.parentNode, second)
	equal(p.backdrop.parentNode, second)
	equal(p.key('Enter'), true)
	equal(p.isOpen(), false)
	deepEqual(p.calls.map(({ id }) => id), ['switch-surface:email'])
})

test('a content portal override and backdrop stay independently bound through a canceled open', async (t) => {
	const first = overlay(t, 'backdrop-portal'), second = overlay(t, 'panel-portal')
	const p = await mount(t, 'portal', (root, panel) => {
		root.setAttribute('container', '#backdrop-portal')
		panel.setAttribute('container', '#panel-portal')
	})
	p.root.addEventListener('openchange', (event) => event.preventDefault(), { once: true })
	p.root.api.setOpen(true)
	equal(p.isOpen(), false)
	equal(p.panel.parentNode, p.root)
	equal(p.backdrop.parentNode, p.root)
	p.root.api.setOpen(true)
	equal(p.panel.parentNode, second)
	equal(p.backdrop.parentNode, first)
	p.root.setAttribute('container', '#panel-portal')
	equal(p.panel.parentNode, second)
	equal(p.backdrop.parentNode, first)
	equal(p.escape(p.box), true)
	equal(p.isOpen(), false)
	p.root.api.setOpen(true)
	equal(p.panel.parentNode, second)
	equal(p.backdrop.parentNode, second)
	p.dismiss.click()
	equal(p.isOpen(), false)
})

test('concurrent palette layers preserve nested Escape handling and clean up on close and removal', async (t) => {
	const container = overlay(t, 'shared-overlay')
	const configure = (root) => root.setAttribute('container', '#shared-overlay')
	const a = await mount(t, 'portal', configure), b = await mount(t, 'portal', configure)
	const nested = await dialog(t)
	b.panel.append(nested.root)
	const registry = globalThis[Symbol.for('ui-sdk.layers@2')]
	const layer = (panel) => registry.stack.find((entry) => entry.el === panel)
	a.root.api.setOpen(true)
	b.root.api.setOpen(true)
	ok(layer(a.panel))
	ok(layer(b.panel))
	equal(a.escape(container), false)
	equal(a.isOpen(), true)
	equal(b.isOpen(), true)
	nested.root.api.setOpen(true)
	ok(layer(nested.panel))
	equal(b.escape(nested.panel), true)
	equal(nested.root.api.isOpen(), false)
	equal(layer(nested.panel), undefined)
	equal(a.isOpen(), true)
	equal(b.isOpen(), true)

	equal(b.escape(b.box), true)
	equal(layer(b.panel), undefined)
	equal(a.isOpen(), true)
	a.root.remove()
	await Promise.resolve()
	equal(layer(a.panel), undefined)
	equal(registry.listening.has(document), false)
	equal(a.escape(container), false)
	const ordinary = await dialog(t)
	ordinary.root.api.setOpen(true)
	equal(a.escape(ordinary.panel), true)
	equal(ordinary.root.api.isOpen(), false)
})
