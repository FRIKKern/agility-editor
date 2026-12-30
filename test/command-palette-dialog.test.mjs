import { deepEqual, equal } from 'node:assert/strict'
import { after, test } from 'node:test'
import { createBarkPaletteFixture } from '../test-support/command-palette.mjs'

const { document, mount, close } = await createBarkPaletteFixture()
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

for (const [target, presentation] of [['box', 'portal'], ['kbd', 'inline']]) {
	test(`Escape from the owned ${target} closes the real ${presentation} dialog`, async (t) => {
		const p = await mount(t, presentation)
		p.open()
		equal(p.escape(p[target]), true)
		equal(p.isOpen(), false)
		deepEqual(p.calls, [])
	})
}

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

for (const mode of ['attribute', 'sheet']) {
	test(`BarkUI palette controls work with a configured ${mode} container`, async (t) => {
		const overlay = document.createElement('div')
		overlay.id = 'overlay'
		document.body.append(overlay)
		t.after(() => overlay.remove())
		const sheet = mode === 'sheet'
		const p = await mount(t, sheet ? 'sheet' : 'portal', (root) => root.setAttribute('container', '#overlay'))
		p.open()
		equal(sheet ? p.panel.parentElement.parentNode : p.panel.parentNode, overlay)
		equal(p.backdrop.parentNode, overlay)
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
