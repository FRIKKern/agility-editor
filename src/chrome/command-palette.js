import { planShellCommand, resolveShellCommands } from '../core/shell-commands.js'
import { createChromeButton } from './button.js'
import { ariaShortcut } from './command-shortcut.js'

/** @import {Command, Context, Input, Intent, Profile, Surface} from '../core/shell-commands.js' */
/** @typedef {Command & { intent?: Intent }} Selection */
/** @typedef {{item: HTMLElement, keys: HTMLElement, command: Command}} Row */
/** @typedef {{profile?: Profile, surface?: Surface, context?: Context,
 * platform?: string, inputs?: Readonly<Record<string, Input>>}} State */
/** @typedef {HTMLElement & {api?: {isOpen(): boolean, setOpen(open: boolean): void}}} Dialog */

const LABELS = {
	'new-field': 'New field', 'bind-field': 'Bind to document field',
	'unbind-field': 'Unbind document field', 'inspect-taste': 'Compare preview stages',
}

const REASONS = {
	'no-selection': 'Select a block first', 'read-only': 'This content is read-only',
	'binding-field': 'Choose a compatible document field',
}

const MARKUP = `<ui-dialog data-slot="agility-command-palette">
<ui-dialog-backdrop hidden></ui-dialog-backdrop>
<ui-dialog-content data-slot="dialog-content" aria-label="Commands" hidden>
<ui-dialog-title>Commands</ui-dialog-title>
<ui-command data-slot="command" auto-highlight="false">
<ui-field><ui-field-label>Filter commands</ui-field-label>
<ui-input>
<input data-slot="command-input" role="combobox" aria-autocomplete="list"
aria-label="Filter commands" autocomplete="off" autocapitalize="none" spellcheck="false" data-autofocus>
</ui-input></ui-field>
<ui-command-list data-slot="command-list" role="listbox" aria-label="Commands"></ui-command-list>
<ui-command-status role="status"></ui-command-status>
</ui-command><div data-dialog-actions></div>
</ui-dialog-content>
</ui-dialog>`

const explain = (reason) =>
	`${REASONS[reason] ?? reason[0].toUpperCase() + reason.slice(1).replaceAll('-', ' ')}.`

let paletteId = 0

/** @param {Document} doc @param {{onRunCommand(command: Selection): void}} options */
export function createCommandPalette(doc, { onRunCommand }) {
	const {body} = new (doc.defaultView?.DOMParser ?? DOMParser)().parseFromString(MARKUP, 'text/html')
	const root = /** @type {Dialog} */ (doc.importNode(body.firstElementChild, true))
	const [backdrop, panel] = /** @type {HTMLCollectionOf<HTMLElement>} */ (root.children)
	const [, part, actions] = /** @type {HTMLCollectionOf<Element & {
		value: string, query: string, filter: Function}>} */ (panel.children)
	const [field, list, status] = part.children
	const wrap = field.children[1]
	const box = wrap.querySelector('input')
	part.id = `agility-commands-${++paletteId}`
	box.setAttribute('aria-controls', list.id = `${part.id}-list`)
	const close = () => setOpen(false)
	const { host, slot, setDisabled } = createChromeButton(doc, 'Commands', () => setOpen(true, true))
	const dismiss = createChromeButton(doc, 'Close', close)
	slot.ariaHasPopup = 'dialog'
	setDisabled(false)
	dismiss.setDisabled(false)
	root.prepend(host)
	actions.append(dismiss.host)
	const links = [[part, panel], [list, part], [field, part], [wrap, field], [box, wrap],
		[host, root], [slot, host], [actions, panel], [dismiss.host, actions], [dismiss.slot, dismiss.host]]
	const hasPlaceholder = () => [...root.childNodes].some((node) =>
		node.nodeType === node.COMMENT_NODE && node.nodeValue === 'ui-dialog content')
	/** @type {HTMLElement} */ let viewport
	function ownsPanel() {
		if (panel.parentNode === root) return backdrop.parentNode === root && !hasPlaceholder()
		if (!root.api || root.ownerDocument !== doc || !panel.isConnected) return false
		const parent = panel.parentElement
		const sheet = panel.getAttribute('data-presentation') === 'sheet'
		const container = sheet ? parent?.parentNode : parent
		if (container !== doc.body && !(sheet && container === root)) return false
		// BarkUI leaves this placeholder until the content returns, including during the closing transition.
		if (backdrop.parentNode !== container || !hasPlaceholder()) return false
		if (!sheet) return true
		if (!parent.matches('ui-dialog-viewport[data-slot="dialog-viewport"]')) return false
		viewport ??= parent
		return parent === viewport
	}
	const live = () => root.isConnected && ownsPanel() && links.every(([child, parent]) => child.parentNode === parent)
	const isOpen = () => root.api?.isOpen() ?? root.hasAttribute('open')
	const ready = () => live() && isOpen()
	/** @type {Map<string, Row>} */ const rows = new Map()
	/** @type {Row} */ let active
	let state
	const owned = (row) => row?.item.parentNode === list
	const available = (row) => owned(row) && !row.item.hidden && row.command.enabled

	const syncAria = () => {
		const open = isOpen()
		if (open) ownsPanel()
		slot.ariaExpanded = box.ariaExpanded = String(open)
	}

	function setOpen(open, focus = false) {
		if (!live() || isOpen() === open) return
		if (focus) slot.focus()
		if (open) {
			box.value = ''
			search()
		}
		if (root.api) root.api.setOpen(open)
		else {
			root.toggleAttribute('open', open)
			panel.hidden = !open;
			(open ? box : slot).focus()
		}
		syncAria()
	}
	function announce(text) { if (status.textContent !== text) status.textContent = text }

	function highlight(next) {
		if (next === active) return
		for (const row of [active, next].filter(owned)) {
			row.item.toggleAttribute('data-highlighted', row === next)
			row.item.ariaSelected = String(row === next)
		}
		active = next
		part.value = next?.command.id ?? null
		const attr = 'aria-activedescendant'
		if (next) box.setAttribute(attr, next.item.id)
		else box.removeAttribute(attr)
	}
	const matches = (row, query) => owned(row) && row.item.textContent.toLowerCase().includes(query)
	part.filter = ({ value }, query) => matches(rows.get(value), query.trim().toLowerCase())
	part.addEventListener('valuechange', (e) => { if (e.target === part) e.preventDefault() })

	function search(reset = true) {
		const query = (part.query = box.value).trim().toLowerCase()
		const items = [...rows.values()].filter(owned)
		for (const row of items) row.item.hidden = !matches(row, query)
		const first = items.find(available)
		if (reset || !available(active)) highlight(first)
		announce(query ? (items.some((row) => !row.item.hidden) ? '' : 'No matching commands.')
			: first ? '' : 'No commands available.')
	}

	function run(id) {
		const row = rows.get(id)
		if (!ready() || !available(row)) return
		const { profile, surface, context, inputs } = state
		const input = Object.hasOwn(inputs || {}, id) ? inputs[id] : undefined
		const result = planShellCommand(profile, surface, context, { id }, input)
		if (result.ok === false && (input || !['binding-field', 'turn-into-type'].includes(result.reason))) {
			return announce(explain(result.reason))
		}
		if (available(row)) close()
		if (isOpen() || !live() || !available(row)) return
		const {choices} = row.command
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
		const display = { Control: 'Ctrl', Meta: mac ? 'Cmd' : 'Super', Alt: mac ? 'Option' : 'Alt' }
		for (const command of resolveShellCommands(profile, surface, { ...context, shortcuts }).commands) {
			const { id, enabled, disabledReason, shortcut } = command
			command.label = LABELS[id] ?? command.label
			let row = rows.get(id)
			if (!row) {
				const item = doc.createElement('ui-command-item')
				const keys = doc.createElement('kbd')
				Object.assign(item, { id: `${part.id}-option-${id}`, textContent: `${command.label} `, role: 'option' })
				item.dataset.slot = 'command-item'
				item.setAttribute('value', id)
				item.ariaSelected = 'false'
				keys.ariaHidden = 'true'
				item.append(keys)
			item.addEventListener('mousedown', (e) => { if (ready() && owned(row)) e.preventDefault() })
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
			const title = enabled ? '' : explain(disabledReason)
			const aria = ariaShortcut(shortcut, context.shortcuts?.[id])
			Object.assign(item, { title, ariaDescription: title || null, ariaKeyShortcuts: aria || null })
			keys.textContent = aria.split('+').map((key) => display[key] ??
				key.replace(/^Arrow(Up|Down|Left|Right)$/, '$1').replace(/^Page(Up|Down)$/, 'Page $1')).join('+')
			keys.hidden = !aria
		}
		search(false)
	}

	box.addEventListener('input', () => { if (ready()) search() })
	panel.addEventListener('keydown', (e) => {
		if (e.defaultPrevented || e.isComposing) return
		const {key, target} = e
		if (key === 'Escape') {
			if (!isOpen()) return
			const el = /** @type {Element} */ (target)
			const nested = /** @type {Dialog} */ (el.closest?.('ui-dialog'))
			if (panel.contains(nested ?? null) && nested.api?.isOpen()) return
			const item = el.closest?.('ui-command-item')
			const belongs = item ? [...rows.values()].some((r) => r.item === item && owned(r))
				: el === panel || el === list || el === box || dismiss.host.contains(el)
			// Capture before BarkUI's content and document listeners can cancel an unowned Escape.
			if (!belongs || !live()) return e.stopPropagation()
			e.preventDefault()
			return close()
		}
		if (target !== box || !ready() || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
		if (!['Home', 'End', 'ArrowDown', 'ArrowUp', 'Enter'].includes(key)) return
		e.preventDefault()
		if (key === 'Enter') return active && run(active.command.id)
		const enabled = [...rows.values()].filter(available)
		if (!enabled.length) return
		const i = enabled.indexOf(active)
		const next = key === 'Home' ? enabled[0] : key === 'End' ? enabled.at(-1)
			: key === 'ArrowDown' ? enabled[(i + 1) % enabled.length] : enabled.at(Math.max(i, 0) - 1)
		highlight(next)
		next.item.scrollIntoView?.({ block: 'nearest' })
	}, true)
	root.addEventListener('openchange', (e) => {
		if (e.target !== root) return
		if (/** @type {CustomEvent} */ (e).detail?.reason === 'escape-key') e.preventDefault()
		else queueMicrotask(syncAria)
	})
	syncAria()
	sync()
	return { root, open: () => setOpen(true), close, sync }
}
