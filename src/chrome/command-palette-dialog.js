/** @typedef {{el?: Element, component?: string, active(): boolean,
 * onEscape?: (event: KeyboardEvent) => void}} Layer */

const barkLayers = () => /** @type {{stack: Layer[]} | undefined} */ (globalThis[Symbol.for('ui-sdk.layers@2')])?.stack
const topBarkLayer = (panel, stack = barkLayers()) => stack?.findLast((entry) =>
	entry.active() && (entry.el?.ownerDocument ?? document) === panel.ownerDocument)

/** @param {Element} panel */
export function delegateBarkEscape(panel) {
	const stack = barkLayers()
	const layer = stack?.findLast(({ el }) => el === panel)
	// The pinned BarkUI layer cancels Escape before emitting openchange. The palette handles its own Escape.
	if (layer) layer.onEscape = undefined
	const top = topBarkLayer(panel, stack)
	return !top || top === layer
}

/** @param {HTMLElement} root */
function* portalScopes(root) {
	for (let scope = /** @type {Document | ShadowRoot} */ (root.getRootNode()); scope;) {
		yield scope
		scope = 'host' in scope ? /** @type {Document | ShadowRoot} */ (scope.host.getRootNode()) : null
	}
}

/** @param {HTMLElement} root @param {string | null} selector */
function resolveBarkPortal(root, selector) {
	if (selector) for (const scope of portalScopes(root)) {
		const target = scope.querySelector(selector)
		if (target) return target
	}
	if (!selector) {
		const inherited = inheritedDialogPortal(root)
		if (inherited) return inherited
	}
	const doc = root.ownerDocument
	return typeof doc.defaultView?.HTMLElement.prototype.showPopover === 'function' ? root : doc.body
}

/** @typedef {{parent: Node, marker?: Node}} PartPlacement */
/** @typedef {{panel: PartPlacement, backdrop: PartPlacement, viewportParent?: Node}} Placement */

const hasNode = (nodes, node) => Array.from(nodes).includes(node)
const isMarker = (node, part) => node.nodeType === node.COMMENT_NODE && node.nodeValue === `ui-dialog ${part}`
const viewportSelector = 'ui-dialog-viewport[data-slot="dialog-viewport"]'
const contentPortalAttrs = new Set(['container', 'initial-focus', 'final-focus', 'keep-mounted', 'inline'])

/** @param {HTMLElement} root */
function inheritedDialogPortal(root) {
	for (let part = root.parentElement; part; part = part.parentElement) {
		if (!part.matches('ui-dialog-content, ui-alert-dialog-content')) continue
		const parent = part.parentElement
		// A sheet passes its external container through the viewport to descendants.
		const container = parent?.matches(viewportSelector) ? parent.parentElement : parent
		if (container && !container.matches('ui-dialog, ui-alert-dialog')) return container
	}
}

/** @param {Node} content @param {Node} panel @param {WeakMap<Node, Node>} placeholders */
function isDialogDescendant(content, panel, placeholders) {
	const seen = new Set()
	for (let node = content; node && !seen.has(node);) {
		if (node === panel) return true
		seen.add(node)
		const marker = placeholders.get(node)
		node = (marker?.isConnected ? marker : node.parentNode) ?? /** @type {ShadowRoot} */ (node.getRootNode()).host
	}
	return false
}

/** @returns {PartPlacement} */
function barkPartPlacement(root, node, part, records, previous = {parent: root}) {
	let marker
	let placement = previous
	for (const {target, addedNodes, removedNodes} of records) {
		if (hasNode(addedNodes, node)) {
			if (marker) placement = { parent: target, marker }
			else if (target === root && hasNode(removedNodes, placement.marker)) placement = { parent: root }
			marker = undefined
		}
		// BarkUI restores the part and leaves a fresh placeholder when it moves to another portal.
		if (target === root && hasNode(removedNodes, node)) {
			marker = Array.from(addedNodes).find((candidate) => isMarker(candidate, part))
		}
	}
	return placement
}

/** @param {HTMLElement} root @param {HTMLElement} panel @param {HTMLElement} backdrop */
export function barkDialogPlacement(root, panel, backdrop) {
	const hasPlaceholder = (part) => [...root.childNodes].some((node) => isMarker(node, part))
	const ownsPlacement = (node, target, part) => node.parentNode === target && hasPlaceholder(part) === (target !== root)
	/** @param {PartPlacement} placement */
	function ownsTracked(node, placement, part) {
		const { parent, marker } = placement
		return node.parentNode === parent && (marker ? marker.parentNode === root : !hasPlaceholder(part))
	}
	const hasSheet = () => panel.getAttribute('data-presentation') === 'sheet'
	const selector = () => root.getAttribute('container')
	const contentSelector = () => panel.getAttribute('container') ?? selector()
	/** @type {Placement | undefined} */ let placed
	/** @type {(() => void) | undefined} */ let readMoves
	/** @type {(() => void) | undefined} */ let stopTracking
	/** @type {HTMLElement} */ let fallbackViewport

	function canOpen() {
		try {
			root.matches(selector() || '*')
			panel.matches(contentSelector() || '*')
			return true
		} catch (error) {
			if (error.name === 'SyntaxError') return false
			throw error
		}
	}

	/** @param {() => boolean} isOpen */
	function trackOpen(isOpen) {
		readMoves?.()
		stopTracking?.()
		const doc = root.ownerDocument
		const Observer = doc.defaultView?.MutationObserver
		if (!Observer) return
		/** @type {WeakMap<Node, Node>} */ const childPlaceholders = new WeakMap()
		const observer = new Observer(refresh)
		const observed = new WeakSet()
		observeScopes(root)
		// A panel attribute can resync the portal while its old container is detached.
		observer.observe(panel, { attributes: true })
		// A re-portal can rebind the BarkUI layer. Suppress its Escape before any target or bubble listeners run.
		const guardEscape = (event) => { if (event.key === 'Escape') delegateBarkEscape(panel) }
		doc.addEventListener('keydown', guardEscape, true)
		doc.addEventListener('keydown', escapeChild)
		doc.addEventListener('openchange', watchChild, true)
		readMoves = refresh
		stopTracking = () => {
			observer.disconnect()
			doc.removeEventListener('keydown', guardEscape, true)
			doc.removeEventListener('keydown', escapeChild)
			doc.removeEventListener('openchange', watchChild, true)
			readMoves = stopTracking = undefined
		}
		queueMicrotask(() => { if (readMoves === refresh) refresh() })

		function observeScopes(origin) {
			// Selectors can change their match through any attribute, including ID swaps.
			for (const scope of portalScopes(origin)) {
				if (observed.has(scope)) continue
				observer.observe(scope, { attributes: true, childList: true, subtree: true })
				observed.add(scope)
			}
		}

		/** @param {CustomEvent} event */
		function watchChild(event) {
			const owner = /** @type {HTMLElement} */ (event.composedPath()[0])
			// BarkUI emits this before moving content out of a shadow root.
			if (event.detail?.value && owner.localName === 'ui-dialog') observeScopes(owner)
		}

		/** @param {KeyboardEvent} event */
		function escapeChild(event) {
			if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
			if (!isOpen() || !root.isConnected) return
			const stack = barkLayers()
			if (topBarkLayer(panel, stack)?.el !== panel) return
			const path = event.composedPath()
			const child = stack.findLast(({el, active}) => el && el !== panel && active() && path.includes(el))
			if (child?.component !== 'dialog') return
			const scope = /** @type {Document | ShadowRoot} */ (child.el.getRootNode())
			if (!child.el.contains(scope.activeElement)) return
			// BarkUI can push the palette above a child when it remounts. Keep Escape with the focused child.
			refresh()
			if (isDialogDescendant(child.el, panel, childPlaceholders)) child.onEscape?.(event)
		}

		function refresh(records = observer.takeRecords()) {
			if (!isOpen() || !root.isConnected) return stopTracking()
			if (!records.length && placed) return
			// A portaled child can lack a BarkUI parent layer when opened without a trigger.
			for (const {addedNodes, removedNodes} of records) {
				if (!addedNodes.length || !removedNodes.length) continue
				const content = Array.from(removedNodes).find((node) => node !== panel && node.localName === 'ui-dialog-content')
				if (!content) continue
				const marker = Array.from(addedNodes).find((node) => isMarker(node, 'content'))
				if (marker) childPlaceholders.set(content, marker)
			}
			const content = barkPartPlacement(root, panel, 'content', records, placed?.panel)
			const shade = barkPartPlacement(root, backdrop, 'backdrop', records, placed?.backdrop)
			const viewport = /** @type {HTMLElement} */ (content.parent)
			const viewportParent = hasSheet() && viewport.matches?.(viewportSelector)
				? sheetParent(viewport, shade, records) : undefined
			placed = { panel: content, backdrop: shade, viewportParent }
		}
	}

	function sheetParent(viewport, shade, records) {
		let parent = placed?.panel.parent === viewport ? placed.viewportParent : undefined
		let previousParent = parent
		let contentMove
		let backdropMove = false
		for (const [index, record] of records.entries()) {
			if (hasNode(record.removedNodes, viewport)) parent ??= record.target
			if (!hasNode(record.addedNodes, viewport)) continue
			parent ??= record.target
			backdropMove ||= record.target === shade.parent
			// BarkUI moves the viewport during the prop update. A detached parent may yield no removal record.
			const previous = records[index - 1]
			const removed = previous && hasNode(previous.removedNodes, viewport)
			const changed = removed ? records[index - 2] : previous
			if ((removed || previousParent?.isConnected === false) &&
				changed?.target === panel && contentPortalAttrs.has(changed.attributeName)) {
				contentMove = record.target
			}
			previousParent = record.target
		}
		const override = panel.getAttribute('container')
		if (override === null && shade !== placed?.backdrop && backdropMove) return shade.parent
		if (contentMove && canOpen()) {
			const target = resolveBarkPortal(root, contentSelector())
			if (target === contentMove) return target
		}
		return parent ?? viewport.parentNode
	}

	function owns(open, enhanced) {
		const inline = ownsPlacement(panel, root, 'content') && ownsPlacement(backdrop, root, 'backdrop')
		readMoves?.()
		if (inline && !open) placed = undefined
		if (inline && (!enhanced || !open)) return true
		if (!enhanced || !panel.isConnected) return false
		if (!canOpen()) return false
		const parent = panel.parentElement
		if (placed) {
			return ownsTracked(panel, placed.panel, 'content') && ownsTracked(backdrop, placed.backdrop, 'backdrop') &&
				(!hasSheet() || (parent?.parentNode === placed.viewportParent && parent.matches(viewportSelector)))
		}
		const container = resolveBarkPortal(root, contentSelector())
		const backdropContainer = resolveBarkPortal(root, selector())
		if (!container || !ownsPlacement(backdrop, backdropContainer, 'backdrop')) return false
		if (!hasSheet()) return ownsPlacement(panel, container, 'content')
		if (parent?.parentNode !== container || !hasPlaceholder('content') ||
			!parent.matches(viewportSelector)) return false
		fallbackViewport ??= parent
		return parent === fallbackViewport
	}

	return { owns, trackOpen, recordOpen: () => readMoves?.(), canOpen }
}
