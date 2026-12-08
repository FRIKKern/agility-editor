/** @typedef {{el?: Element, component?: string, active(): boolean,
 * onEscape?: (event: KeyboardEvent) => void}} Layer */

const barkLayers = () => /** @type {{stack: Layer[]} | undefined} */ (globalThis[Symbol.for('ui-sdk.layers@2')])?.stack
const topBarkLayer = (panel, stack = barkLayers()) => stack?.findLast((entry) =>
	entry.active() && (entry.el?.ownerDocument ?? document) === panel.ownerDocument)

/** @param {Element} panel */
export function delegateBarkEscape(panel) {
	const stack = barkLayers()
	const layer = stack?.findLast(({ el }) => el === panel)
	// BarkUI cancels Escape before openchange. The palette handles its own Escape.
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

const hasNode = (nodes, node) => [...nodes].includes(node)
const isMarker = (node, part) => node.nodeType === node.COMMENT_NODE && node.nodeValue === `ui-dialog ${part}`
const viewportSelector = 'ui-dialog-viewport[data-slot="dialog-viewport"]'

const shadowWatchers = new WeakMap()

function watchShadowDialogs(root, watch) {
	const proto = Object.getPrototypeOf(root)
	let watchers = shadowWatchers.get(proto)
	if (!watchers) {
		const register = proto.register
		if (typeof register !== 'function') return
		const listeners = new Set()
		// Registration precedes portaling, even on a silent `open` write.
		function registerPart(part) {
			if (part.slot === 'content' && this.getRootNode().mode === 'open') {
				for (const listener of listeners) listener(this)
			}
			return register.call(this, part)
		}
		const stop = () => {
			if (proto.register === registerPart) proto.register = register
			shadowWatchers.delete(proto)
		}
		proto.register = registerPart
		watchers = { listeners, stop }
		shadowWatchers.set(proto, watchers)
	}
	watchers.listeners.add(watch)
	return () => {
		watchers.listeners.delete(watch)
		if (!watchers.listeners.size) watchers.stop()
	}
}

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
		// BarkUI restores the part before leaving a fresh placeholder for the move.
		if (target === root && hasNode(removedNodes, node)) {
			marker = [...addedNodes].find((candidate) => isMarker(candidate, part))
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
		const openingParent = resolveBarkPortal(root, contentSelector())
		/** @type {WeakMap<Node, Node>} */ const childPlaceholders = new WeakMap()
		const observer = new Observer(refresh)
		const observed = new WeakSet()
		observeScopes(root)
		observeShadows(panel)
		const unwatch = watchShadowDialogs(root, (owner) => owner.ownerDocument === doc && observeScopes(owner))
		const owner = /** @type {HTMLElement & {update?(part: {el: Element}, rebind: boolean): void}} */ (root)
		const update = owner.update
		const ownUpdate = Object.hasOwn(owner, 'update')
		if (update) owner.update = updatePart
		// Remounting can rebind Escape. Suppress BarkUI's handler in capture.
		const guardEscape = (event) => { if (event.key === 'Escape') delegateBarkEscape(panel) }
		doc.addEventListener('keydown', guardEscape, true)
		doc.addEventListener('keydown', escapeChild)
		doc.addEventListener('openchange', watchChild, true)
		readMoves = refresh
		stopTracking = () => {
			observer.disconnect()
			unwatch?.()
			if (owner.update === updatePart) {
				if (ownUpdate) owner.update = update
				else delete owner.update
			}
			doc.removeEventListener('keydown', guardEscape, true)
			doc.removeEventListener('keydown', escapeChild)
			doc.removeEventListener('openchange', watchChild, true)
			readMoves = stopTracking = undefined
		}
		queueMicrotask(() => { if (readMoves === refresh) refresh() })

		function updatePart(part, rebind) {
			const viewport = part.el === panel && hasSheet() ? panel.parentElement : null
			if (!viewport?.matches(viewportSelector) || !canOpen()) return update.call(this, part, rebind)
			// BarkUI moves the viewport during the part update.
			const previous = viewport.parentNode
			const target = resolveBarkPortal(root, contentSelector())
			update.call(this, part, rebind)
			if (target !== previous && viewport.parentNode === target) {
				refresh()
				if (placed?.panel.parent === viewport) placed.viewportParent = target
			}
		}

		function observe(scope) {
			if (observed.has(scope)) return
			observer.observe(scope, { childList: true, subtree: true })
			observed.add(scope)
		}

		function observeScopes(origin) {
			for (const scope of portalScopes(origin)) observe(scope)
		}

		function observeShadows(container) {
			for (const host of [container, ...container.querySelectorAll('*')]) {
				const shadow = host.shadowRoot
				if (!shadow) continue
				observe(shadow)
				observeShadows(shadow)
			}
		}

		/** @param {CustomEvent} event */
		function watchChild(event) {
			const owner = /** @type {HTMLElement} */ (event.composedPath()[0])
			// Observe the shadow root before BarkUI portals the content.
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
			// Remounts can put the palette above the focused child. Give the child Escape.
			refresh()
			if (isDialogDescendant(child.el, panel, childPlaceholders)) child.onEscape?.(event)
		}

		function refresh(records = observer.takeRecords()) {
			if (!isOpen() || !root.isConnected) return stopTracking()
			if (!records.length && placed) return
			// A portaled child can lack a BarkUI parent layer when opened without a trigger.
			for (const {addedNodes, removedNodes} of records) {
				if (!addedNodes.length || !removedNodes.length) continue
				const content = [...removedNodes].find((node) => node !== panel && node.localName === 'ui-dialog-content')
				if (!content) continue
				const marker = [...addedNodes].find((node) => isMarker(node, 'content'))
				if (marker) childPlaceholders.set(content, marker)
			}
			const content = barkPartPlacement(root, panel, 'content', records, placed?.panel)
			const shade = barkPartPlacement(root, backdrop, 'backdrop', records, placed?.backdrop)
			const viewport = /** @type {HTMLElement} */ (content.parent)
			const viewportParent = hasSheet() && viewport.matches?.(viewportSelector)
				? sheetParent(viewport, shade, records) : undefined
			placed = { panel: content, backdrop: shade, viewportParent }
		}

		function sheetParent(viewport, shade, records) {
			if (!panel.hasAttribute('container') && shade !== placed?.backdrop &&
				records.some((r) => r.target === shade.parent && hasNode(r.addedNodes, viewport))) return shade.parent
			if (placed?.panel.parent === viewport && placed.viewportParent) return placed.viewportParent
			// BarkUI inserts the viewport before it mounts the panel.
			const mount = records.find((r) => hasNode(r.addedNodes, r.target === viewport ? panel : viewport))
			return mount && mount.target !== viewport ? mount.target : openingParent
		}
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
