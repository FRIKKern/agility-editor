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
