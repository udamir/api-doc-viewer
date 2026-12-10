// The component's root node: the document, or the shadow root it is mounted in. Focus, outside clicks and pop-up
// layers are read against it, so a component inside a shadow root works as it does on the page.

/** the shadow root an element is in, else its document */
export function rootOf(el: Node): Document | ShadowRoot {
  const r = el.getRootNode?.()
  return typeof ShadowRoot !== 'undefined' && r instanceof ShadowRoot ? r : (el.ownerDocument ?? document)
}

/** the focused element as seen from an element's root (inside a shadow root: the element there, not its host) */
export const activeIn = (el: Node): Element | null => rootOf(el).activeElement

/** whether an event passed through any of the nodes (composedPath: right across shadow boundaries) */
export function inPath(ev: Event, ...nodes: (Node | null | undefined)[]): boolean {
  const path = ev.composedPath?.() ?? []
  if (!path.length) {
    const t = ev.target as Node | null
    return nodes.some((n) => !!n && !!t && n.contains(t))
  }
  return nodes.some((n) => !!n && path.includes(n))
}

/** pop-up containers set for a component (`portal` options), by the component's host element */
const portals = new WeakMap<Node, HTMLElement | ShadowRoot>()

/** where the pop-up lists of the component at `host` open (undefined: its root node) */
export function setPortal(host: Node, portal: HTMLElement | ShadowRoot | undefined): void {
  if (portal) portals.set(host, portal)
  else portals.delete(host)
}

/** the portal of the closest component above `el` (across shadow hosts), if one was set */
export function portalOf(el: Node): HTMLElement | ShadowRoot | undefined {
  for (let n: Node | null = el; n;) {
    const p = portals.get(n)
    if (p) return p
    n = n.parentNode ?? (typeof ShadowRoot !== 'undefined' && n instanceof ShadowRoot ? n.host : null)
  }
  return undefined
}
