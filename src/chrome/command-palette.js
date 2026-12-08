import { planShellCommand, resolveShellCommands } from '../core/shell-commands.js'
import { createChromeButton } from './button.js'

/** @import {Command, Context, Input, Intent, Profile, Surface} from '../core/shell-commands.js' */
/** @typedef {Command & { intent?: Intent }} Selection */
/** @typedef {{item: HTMLElement, keys: HTMLElement, command: Command}} Row */
/** @typedef {{profile?: Profile, surface?: Surface, context?: Context,
 *   platform?: string, inputs?: Readonly<Record<string, Input>>}} State */
/** @typedef {HTMLElement & {api?: {isOpen(): boolean, setOpen(open: boolean): void}}} Dialog */

const LABELS = {
  'new-field': 'New field', 'bind-field': 'Bind to document field',
  'unbind-field': 'Unbind document field', 'inspect-taste': 'Compare preview stages',
}

const REASONS = {
  'no-selection': 'Select a block first', 'read-only': 'This content is read-only',
  'binding-field': 'Choose a compatible document field',
}

const MARKUP = `
<ui-dialog data-slot="agility-command-palette">
	<ui-dialog-backdrop hidden></ui-dialog-backdrop>
	<ui-dialog-content data-slot="dialog-content" aria-label="Commands" hidden>
		<ui-dialog-title>Commands</ui-dialog-title>
		<ui-command data-slot="command" auto-highlight="false">
			<ui-field>
				<ui-field-label>Filter commands</ui-field-label>
				<ui-command-input>
					<input data-slot="command-input" role="combobox" aria-autocomplete="list"
						aria-label="Filter commands" autocomplete="off" data-autofocus>
				</ui-command-input>
			</ui-field>
			<ui-command-list data-slot="command-list" role="listbox" aria-label="Commands"></ui-command-list>
			<ui-command-status role="status"></ui-command-status>
		</ui-command>
		<div data-dialog-actions></div>
	</ui-dialog-content>
</ui-dialog>`

function reasonText(reason) {
	return `${REASONS[reason] ?? reason[0].toUpperCase() + reason.slice(1).replaceAll('-', ' ')}.`
}
const ARIA_KEYS = new Map([
	['ctrl', 'Control'], ['esc', 'Escape'],
	['up', 'ArrowUp'], ['down', 'ArrowDown'], ['left', 'ArrowLeft'], ['right', 'ArrowRight'],
])
// Deflate data from https://www.w3.org/TR/uievents-key/.
const keys = `eNptVtty4jgQ/RV9QiCzH8Cd7ARC2QxTO2/CbkDBSC5JhvD3e1qSMZCpAumcduvWN2mwyd503Xgx2GQrcyErBkVBNfheKi0GVTWS
ulSl9OTA6oPUzYmsK
kA8/2dW1gcxqOv8onwBZK25jM1FR/ROOx9RpvaHBH/VYuA9NJpSmaGspC4oKt4Jkn6UODc0xvk474Nobfb7ip6EvAALprIkO7VG+zuekbSR5g120+hyYU
pa0ldSWlvaVtQtFXk75cZUMED3NfJF4+meQ3soi6OrZUFiaPkompwLwzrKWjCHI8vKLZ7Ks7GK7d0KjL1IW7Z0bk7U4ox2ltyhpTmOVnTMm1qMZFWhgc9
k6qamaBwwbMxfavdusPgIntVUhR0mjO2NKjbWqDKOYltigFdGJ7OPYLkYPyNTGTt9yahMsDezRDqR/n9UVeaS2OuwaijhH1C7JvwPb5yHnOqwIPwGryxI
NwFbU3F/JsvL1RiFA0OE1cebTIxJlmgqgivG6oSjonN1Ja/5RdZiolwjJp9UeDHRJf+DaSZYw4qJlY4mZicmrpA1ickXzzz5ooIdO/lSXrRuCSZ5eaS9R
9p/pK83mlGBNV+eeO+J9594Nx4etfTySHuPtP9IMVZpWXGEMyrFVOMXPD4zIepmJgTUDJlQT5V1PsJ32aKQGQGtLJ2VQfDMGoX5Qstfx/IaSavAgrnU+y
YuDPgpW3SUx0bM4StHfm7MEbiqxVxtyWpUGSAr91LLG/gpvTwGAe9zfq3hrze9M2gchwI6L7XPiF0t/m3atX5iTAs+VUJpqp907fVC2xd80mVz2nI2lUp
WEDS6OKCkVaqQHOy976J+EiGGSJfIkUQRprLwLtGFVO10C557hR1Sq7tonCoeJKuD0ZRwXnD65PJ8+5rXlq12IPJJ8pu2KdU7AXK8JcaWK2sKFBoDBaWP
aJyHaG9ZSZ0pZBiKY4iHd7P/2O0E77mtOIzZrteAcpwUAKXBBmuGI8EmLqFYLDmmAo9VI8ApTHybkwUhuqJJZNNqsS06dPcBaWDakRldOIwDzo+q5hju5
mXJw0K5p2cVSJ5UUCYDWps6FJtI+CQh9jt6S4AFeSkWqrCmZp+latgJ7m6JZ2G4Kp6FKLVsUi68exJLeVZ75MKbvsGwkZZ8NB2+bWlJF8Fat/s6sFshii
U9yH4hYBAFO4UtL41uS+rSeLVL4S2QECEoPvSYTphRfNQo5iu5j4digD2vpLJK79E7rBc9tlJ6FXUAFuYcJclCDHkce5qbvCYqo3bLMkJh6Chrh3dJaDl
A2xN3B11hEz62MW1EinvuEZ4ZNM0pbSEr3s1lKD3K/lXEyAoLBQujAhiR7YbXGk8JkZmT/FQiXw/jHQcQ98JpKfJC6mRWl+aOq9+eE6CmqoIdcZ3wzZOT
9zCYE/lB4b2TA1fUHSQ3O98LbT+0r6H9IXiDXFysxSRwD+dxEoadtcvXuGVHB+L1UKmSMdqPKJLl9iryZuuVZ0HDlTS/nra4V2MXtrre4Pc6Dim+3gy4Q
mg5kngDMeUkH5MrrArvgL+IFuorePSvX+DO9SaVHReSbb0ZoyrnZM+q4BWiqVMfngIaur1vkv6DxCHGe98kN535ePHWuycPX17vyY+WbGYDHhJrWXyKgC
7JX4xlK8U7A+8HxNF6EwNjvckkPyxvp8nh1gqueMDD/J6NHljy1nqzJnjbeYsbaYAb3OwfZWO1Vx6XFYSKnzpruRXr8PjBNn8h3tHgRtac03iTbYDNLTA
3Brsb8133Wx45kX/z7fCH4uWc+vau/mPMCZWIOy483MdN/g+hxoCx`
const bytes = Uint8Array.from(atob(keys), (char) => char.charCodeAt(0))
const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))
for (const key of (await new Response(stream).text()).split(' ')) ARIA_KEYS.set(key.toLowerCase(), key)

function ariaShortcut(shortcut, configured) {
	if (!shortcut) return ''
	const raw = typeof configured === 'string' ? configured.split('+').pop().trim() : ''
	const custom = /[A-Z]/.test(raw) ? raw.toLowerCase() : ''
	return shortcut.split('+').map((key) =>
		ARIA_KEYS.get(key) ?? (custom === key ? raw : key[0].toUpperCase() + key.slice(1))).join('+')
}

let paletteId = 0

/** @param {Document} doc @param {{ onRunCommand: (command: Selection) => void }} options */
export function createCommandPalette(doc, { onRunCommand }) {
	const parser = new (doc.defaultView?.DOMParser ?? DOMParser)()
	const page = parser.parseFromString(MARKUP, 'text/html')
	const root = /** @type {Dialog} */ (doc.importNode(page.body.firstElementChild, true))
	const [, panel] = /** @type {HTMLCollectionOf<HTMLElement>} */ (root.children)
	const [, part, actions] = /** @type {HTMLCollectionOf<HTMLElement & {
		value?: string, query?: string, filter?: Function}>} */ (panel.children)
	const [field, list, status] = part.children
	const [, input] = field.children
	const filter = input.querySelector('input')
	part.id = `agility-commands-${++paletteId}`
	filter.setAttribute('aria-controls', list.id = `${part.id}-list`)
	const close = () => setOpen(false)
	const trigger = createChromeButton(doc, 'Commands', () => setOpen(true, true))
	const dismiss = createChromeButton(doc, 'Close', close)
	trigger.slot.ariaHasPopup = 'dialog'
	for (const button of [trigger, dismiss]) button.setDisabled(false)
	root.prepend(trigger.host)
	actions.append(dismiss.host)
	const links = [[panel, root], [part, panel], [list, part], [field, part], [input, field], [filter, input],
		[trigger.host, root], [trigger.slot, trigger.host], [actions, panel], [dismiss.host, actions],
		[dismiss.slot, dismiss.host]]
	const live = () => root.isConnected && links.every(([child, parent]) => child.parentNode === parent)
	const isOpen = () => root.api?.isOpen() ?? root.hasAttribute('open')
	const interactive = () => live() && isOpen()
	/** @type {Map<string, Row>} */ const rows = new Map()
	/** @type {Row} */ let active
	let state
	const owned = (row) => row?.item.parentNode === list
	const available = (row) => owned(row) && !row.item.hidden && row.command.enabled

	const syncExpanded = () => { trigger.slot.ariaExpanded = filter.ariaExpanded = String(isOpen()); }

	function setOpen(open, fromTrigger = false) {
		if (!live() || isOpen() === open) return
		if (fromTrigger) trigger.slot.focus()
		if (open) {
			filter.value = ''
			filterRows()
		}
		if (root.api) root.api.setOpen(open)
		else {
			root.toggleAttribute('open', open)
			panel.hidden = !open;
			(open ? filter : trigger.slot).focus()
		}
		syncExpanded()
	}
	function announce(text) { if (status.textContent !== text) status.textContent = text; }

	function highlight(next) {
		if (next === active) return
		for (const row of [active, next].filter(owned)) {
			row.item.toggleAttribute('data-highlighted', row === next)
			row.item.ariaSelected = String(row === next)
		}
		active = next
		part.value = next?.command.id ?? null
		if (next) filter.setAttribute('aria-activedescendant', next.item.id)
		else filter.removeAttribute('aria-activedescendant')
	}
	const matches = (row, query) => owned(row) && row.item.textContent.toLowerCase().includes(query)
	part.filter = ({ value }, query) => matches(rows.get(value), query.trim().toLowerCase())
	part.addEventListener('valuechange', (event) => { if (event.target === part) event.preventDefault(); })

	function filterRows(reset = true) {
		const query = (part.query = filter.value).trim().toLowerCase()
		const items = [...rows.values()].filter(owned)
		for (const row of items) row.item.hidden = !matches(row, query)
		const first = items.find(available)
		if (reset || !available(active)) highlight(first)
		announce(query ? (items.some((row) => !row.item.hidden) ? '' : 'No matching commands.')
			: first ? '' : 'No commands available.')
	}

	function run(id) {
		const row = rows.get(id)
		if (!interactive() || !available(row)) return
		const { profile, surface, context, inputs } = state
		const input = Object.hasOwn(inputs || {}, id) ? inputs[id] : undefined
		const result = planShellCommand(profile, surface, context, { id }, input)
		if (result.ok === false && (input || !['binding-field', 'turn-into-type'].includes(result.reason))) {
			return announce(reasonText(result.reason))
		}
		if (available(row)) close()
		if (isOpen() || !live() || !available(row)) return
		const { choices } = row.command
		onRunCommand({ ...row.command, ...(choices && { choices: choices.slice() }),
			...(result.ok && { intent: result.intent }) })
	}

	/** @param {State} [next] */
	function sync({ profile = 'page-builder', surface = 'web', context = {}, inputs = {},
		platform = doc.defaultView?.navigator.platform ?? '' } = {}) {
		state = { profile, surface, context, inputs }
		const mac = /^(mac|darwin)/i.test(platform.trim())
		const shortcuts = Object.fromEntries(Object.entries(context.shortcuts ?? {}).map(([id, chord]) =>
			[id, typeof chord === 'string' ? chord.replace(/\bmod(?=\s*\+)/gi, mac ? 'Meta' : 'Ctrl') : chord]))
		const display = { Control: 'Ctrl', Meta: mac ? 'Cmd' : 'Super', Alt: mac ? 'Option' : 'Alt',
			ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', PageUp: 'Page Up', PageDown: 'Page Down' }
		for (const command of resolveShellCommands(profile, surface, { ...context, shortcuts }).commands) {
			const { id, enabled, disabledReason, shortcut } = command
			command.label = LABELS[id] ?? command.label
			let row = rows.get(id)
			if (!row) {
				const item = doc.createElement('ui-command-item')
				const keys = doc.createElement('kbd')
				item.id = `${part.id}-option-${id}`
				item.textContent = `${command.label} `
				item.role = 'option'
				item.dataset.slot = 'command-item'
				item.setAttribute('value', id)
				item.ariaSelected = 'false'
				keys.ariaHidden = 'true'
				item.append(keys)
				item.addEventListener('mousedown', (event) => { if (interactive() && owned(row)) event.preventDefault(); })
				item.addEventListener('click', ({ target }) => {
				if (/** @type {Element} */ (target).closest?.('ui-command-item') === item) run(id)
			})
				row = { item, keys, command }
				rows.set(id, row)
				list.append(item)
			}
			row.command = command
			const { item, keys } = row
			for (const attr of ['disabled', 'data-disabled']) item.toggleAttribute(attr, !enabled)
			item.ariaDisabled = String(!enabled)
			item.title = enabled ? '' : reasonText(disabledReason)
			const aria = ariaShortcut(shortcut, context.shortcuts?.[id])
			item.ariaDescription = item.title || null
			item.ariaKeyShortcuts = aria || null
			keys.textContent = aria.split('+').map((key) => display[key] ?? key).join('+')
			keys.hidden = !aria
		}
		filterRows(false)
	}

	filter.addEventListener('input', () => { if (interactive()) filterRows(); })
	panel.addEventListener('keydown', (event) => {
		if (!interactive() || event.defaultPrevented || event.isComposing) return
		const { key, target } = event
		if (key === 'Escape' && /** @type {Element} */ (target).closest?.('ui-dialog') === root) {
			event.preventDefault()
			return close()
		}
		if (target !== filter || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
		if (!['Home', 'End', 'ArrowDown', 'ArrowUp', 'Enter'].includes(key)) return
		event.preventDefault()
		if (key === 'Enter') return active && run(active.command.id)
		const enabled = [...rows.values()].filter(available)
		if (!enabled.length) return
		const index = enabled.indexOf(active)
		const next = key === 'Home' ? enabled[0] : key === 'End' ? enabled.at(-1)
			: key === 'ArrowDown' ? enabled[(index + 1) % enabled.length] : enabled.at(Math.max(index, 0) - 1)
		highlight(next)
		next.item.scrollIntoView?.({ block: 'nearest' })
	}, true)
	// BarkUI emits before update.
	root.addEventListener('openchange', (event) => { if (event.target === root) queueMicrotask(syncExpanded); })
	syncExpanded()
	sync()
	return { root, open: () => setOpen(true), close, sync }
}
