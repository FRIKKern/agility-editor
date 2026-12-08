import { deepEqual, equal } from 'node:assert/strict'
import { after, test } from 'node:test'
import { createBarkPaletteFixture } from '../test-support/command-palette.mjs'

const { document, window, mount, close } = await createBarkPaletteFixture()
after(close)

test('real portaled BarkUI palette runs an enabled command and closes through its controls', async (t) => {
	const p = await mount(t)
	p.open()
	p.row.click()
	equal(p.isOpen(), false)
	equal(p.trigger.ariaExpanded, 'false')
	deepEqual(p.calls.map(({ id, intent }) => [id, intent]), [
		['switch-surface:email', { kind: 'switch-surface', from: 'web', to: 'email' }],
	])
	p.open()
	p.dismiss.click()
	equal(p.isOpen(), false)
	equal(p.trigger.ariaExpanded, 'false')
	equal(p.calls.length, 1)
})

for (const presentation of ['portal', 'inline']) {
	for (const target of ['box', 'panel', 'list', 'dismiss', 'row', 'kbd']) {
		test(`Escape from the owned ${target} closes the real ${presentation} dialog`, async (t) => {
			const p = await mount(t, presentation)
			p.open()
			equal(p.escape(p[target]), true)
			equal(p.isOpen(), false)
			deepEqual(p.calls, [])
		})
	}
}

test('real portaled BarkUI leaves Escape uncanceled from a moved row or list', async (t) => {
	const p = await mount(t)
	const part = p.list.parentNode
	const foreignRow = p.row.cloneNode(true)
	foreignRow.removeAttribute('id')
	foreignRow.setAttribute('value', 'foreign')
	p.open()
	p.panel.append(p.row)
	for (const target of [p.row, p.kbd]) equal(p.escape(target), false)
	equal(p.isOpen(), true)
	const nested = document.createElement('ui-dialog')
	p.panel.append(nested)
	nested.append(p.row)
	equal(p.escape(p.kbd), false)
	equal(p.isOpen(), true)
	p.list.append(p.row, foreignRow)
	for (const target of [foreignRow, foreignRow.querySelector('kbd')]) equal(p.escape(target), false)
	equal(p.isOpen(), true)
	p.panel.append(p.list)
	for (const target of [p.list, p.row, p.kbd]) equal(p.escape(target), false)
	equal(p.isOpen(), true)
	part.append(p.list)
	equal(p.escape(p.kbd), true)
	equal(p.isOpen(), false)
	deepEqual(p.calls, [])
})

test('Escape outside the BarkUI palette reaches other listeners uncanceled', async (t) => {
	const p = await mount(t)
	const outside = document.createElement('div')
	document.body.append(outside)
	t.after(() => outside.remove())
	const seen = []
	const onKey = (event) => seen.push([event.currentTarget, event.defaultPrevented])
	outside.addEventListener('keydown', onKey)
	p.open()
	document.addEventListener('keydown', onKey)
	t.after(() => document.removeEventListener('keydown', onKey))
	outside.append(p.row)
	for (const target of [p.row, p.kbd, outside]) {
		equal(p.escape(target), false)
		equal(p.isOpen(), true)
	}
	deepEqual(seen, Array.from({ length: 3 }, () => [[outside, false], [document, false]]).flat())
	p.list.append(p.row)
	equal(p.escape(p.row), true)
	equal(p.isOpen(), false)
	equal(p.escape(outside), false)
	p.root.api.setOpen(true)
	equal(p.escape(outside), false)
	equal(p.isOpen(), true)
	p.root.remove()
	equal(p.escape(outside), false)
})

test('a real nested BarkUI dialog handles its own Escape', async (t) => {
	const p = await mount(t)
	p.open()
	const nested = document.createElement('ui-dialog')
	const content = document.createElement('ui-dialog-content')
	nested.append(content)
	p.panel.append(nested)
	await Promise.resolve()
	nested.api.setOpen(true)
	equal(p.escape(content), true)
	equal(nested.api.isOpen(), false)
	equal(p.isOpen(), true)
	equal(p.escape(p.box), true)
	equal(p.isOpen(), false)
})

for (const mode of ['attribute', 'property', 'sheet', 'inline sheet']) {
	test(`BarkUI palette controls work with a configured ${mode} container`, async (t) => {
		const overlay = document.createElement('div')
		overlay.id = 'overlay'
		document.body.append(overlay)
		t.after(() => overlay.remove())
		const sheet = mode.includes('sheet')
		const p = await mount(t, sheet ? 'sheet' : 'portal', (root) => {
			if (mode === 'property') Reflect.set(root, 'container', '#overlay')
			else if (mode === 'inline sheet') {
				root.id = 'sheet-palette'
				root.setAttribute('container', '#sheet-palette')
			} else root.setAttribute('container', '#overlay')
		})
		p.open()
		const container = mode === 'inline sheet' ? p.root : overlay
		equal(sheet ? p.panel.parentElement.parentNode : p.panel.parentNode, container)
		equal(p.backdrop.parentNode, container)
		equal(p.escape(p.box), true)
		equal(p.isOpen(), false)
		p.open()
		equal(p.key('Enter'), true)
		equal(p.isOpen(), false)
		p.open()
		p.row.click()
		equal(p.isOpen(), false)
		p.open()
		p.dismiss.click()
		equal(p.isOpen(), false)
		deepEqual(p.calls.map(({ id }) => id), ['switch-surface:email', 'switch-surface:email'])
	})
}

test('BarkUI palette follows the portal inherited from an enclosing dialog', async (t) => {
	const overlay = document.createElement('div')
	overlay.id = 'parent-overlay'
	const outer = document.createElement('ui-dialog')
	outer.setAttribute('container', '#parent-overlay')
	const content = document.createElement('ui-dialog-content')
	outer.append(content)
	document.body.append(outer, overlay)
	t.after(() => { outer.remove(); overlay.remove() })
	const p = await mount(t, 'portal', () => {})
	outer.api.setOpen(true)
	content.append(p.root)
	p.open()
	equal(p.panel.parentNode, overlay)
	equal(p.backdrop.parentNode, overlay)
	equal(p.escape(p.box), true)
	equal(p.isOpen(), false)
	equal(outer.api.isOpen(), true)
	outer.api.setOpen(false)
})

test('BarkUI palette rejects a replacement matching its portal selector', async (t) => {
	const overlay = document.createElement('div')
	overlay.id = 'overlay'
	document.body.append(overlay)
	const p = await mount(t, 'portal', (root) => root.setAttribute('container', '#overlay'))
	p.open()
	const replacement = overlay.cloneNode(false)
	overlay.replaceWith(replacement)
	t.after(() => replacement.remove())
	replacement.append(p.backdrop, p.panel)
	equal(p.escape(p.box), false)
	equal(p.key('Enter'), false)
	p.row.click()
	p.dismiss.click()
	equal(p.isOpen(), true)
	deepEqual(p.calls, [])
})

test('BarkUI palette ignores malformed portal selectors', async (t) => {
	const p = await mount(t, 'portal', (root) => root.setAttribute('container', '['))
	p.trigger.click()
	equal(p.isOpen(), false)
	p.root.removeAttribute('container')
	p.open()
	p.root.setAttribute('container', '[')
	equal(p.escape(p.box), false)
	equal(p.isOpen(), true)
})

test('real BarkUI rejects a detached or foreign palette panel', async (t) => {
	const p = await mount(t)
	const foreign = document.createElement('div')
	document.body.append(foreign)
	t.after(() => foreign.remove())
	p.open()
	for (const move of [() => p.panel.remove(), () => foreign.append(p.panel)]) {
		move()
		p.row.click()
		p.dismiss.click()
		equal(p.escape(p.kbd), false)
		equal(p.isOpen(), true)
		deepEqual(p.calls, [])
	}
	document.body.append(p.panel)
	p.root.remove()
	p.row.click()
	p.dismiss.click()
	equal(p.escape(p.kbd), false)
	deepEqual(p.calls, [])
})

test('real BarkUI keeps sheet content owned by its own viewport', { timeout: 2000 }, async (t) => {
	const p = await mount(t, 'sheet')
	p.open()
	const viewport = p.panel.parentElement
	if (p.panel.hidden) {
		await new Promise((resolve) => {
			const observer = new window.MutationObserver(() => {
				if (p.panel.hidden) return
				observer.disconnect()
				resolve(undefined)
			})
			observer.observe(p.panel, { attributeFilter: ['hidden'] })
			t.after(() => observer.disconnect())
		})
	}
	const foreignViewport = viewport.cloneNode(false)
	document.body.append(foreignViewport)
	t.after(() => foreignViewport.remove())
	foreignViewport.append(p.panel)
	p.row.click()
	p.dismiss.click()
	equal(p.escape(p.kbd), false)
	equal(p.isOpen(), true)
	deepEqual(p.calls, [])
	viewport.append(p.panel)
	equal(p.escape(p.kbd), true)
	equal(p.isOpen(), false)
})

test('moving an inline panel to the body does not turn it into a BarkUI portal', async (t) => {
	const p = await mount(t, 'inline')
	p.open()
	document.body.append(p.backdrop, p.panel)
	p.row.click()
	p.dismiss.click()
	equal(p.escape(p.kbd), false)
	equal(p.isOpen(), true)
	deepEqual(p.calls, [])
})
