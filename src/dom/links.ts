/** Links in descriptions: a host decides where they go (a portal's router, a new tab, nowhere). */
import type { LinkRule } from '../core/link-rules'

/** a link of a description that was clicked */
export interface LinkContext {
  /**
   * the link's target as written in the description (`../docs/auth.md`, `https://…`; `#` for a refused scheme); a
   * schema link: its entry's route under hash routing (`#entry=…`), else `#`
   */
  href: string
  text: string
  /** the entry whose description it is (an entry key in a workspace); none in an overview */
  entry?: string
  /** a workspace: the file of that entry, or of the overview shown */
  file?: string
  /** 'text' a link the description wrote, 'rule' made by a link rule, 'schema' a schema link */
  origin: 'text' | 'rule' | 'schema'
  /** a schema link: the entry it opens (an entry key in a workspace) and its file */
  schema?: { entry: string; file?: string }
}

export interface LinkOptions {
  /**
   * where external http(s) links open (default '_blank', with rel="noopener noreferrer"); relative and `#` links open
   * in the page that shows the viewer, whatever this says
   */
  target?: '_blank' | '_self'
  /** a click on a description link: return true when the host handled it (the browser then does nothing) */
  onClick?(c: LinkContext, e: MouseEvent): boolean
  /** ticket and other link rules, applied in order to description text (default none) */
  rules?: readonly LinkRule[]
  /** code spans and names never link to schemas (default false: they do); explicit ref links still do */
  disableSchemaLinks?: boolean
}

/** an http(s) link to another site: `https://…`, `//host/…` (also written `/\host` or `\\host`, as a browser reads it) */
const EXTERNAL = /^(https?:|[\\/]{2})/i

/** what a shell does with schema links: the file of an entry key, and opening it (none: the link only reports) */
export interface SchemaLinks {
  fileOf(entry: string): string | undefined
  open?(schema: { entry: string; file?: string }): void
  /** the entry's route (hash routing): written into the link's href before the click is reported (D-17) */
  href?(entry: string): string
}

/** a click that asks for another tab or window (Ctrl/Cmd, Shift, a button other than the primary one) */
const elsewhere = (ev: MouseEvent) => ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.button !== 0

/**
 * Follow clicks on the description links under `root`: `where` names the entry and file of a link, `emit` gets each
 * click, then `onClick` may take it over. Otherwise a schema link opens through `schema.open` (design.md D-11), a `#…`
 * link stays in the page and goes nowhere (D-12), and an external link opens in `target` (a relative link in the page
 * itself).
 */
export function followLinks(
  root: HTMLElement,
  options: () => LinkOptions | undefined,
  where: (a: HTMLElement) => { entry?: string; file?: string },
  emit: (c: LinkContext) => void,
  schema?: SchemaLinks,
): () => void {
  const onClick = (ev: MouseEvent) => {
    const t = (ev.composedPath()[0] ?? ev.target) as Element
    const a = t?.closest?.<HTMLAnchorElement>('a[data-av-link]')
    if (!a || !root.contains(a)) return
    const target = a.dataset.entry
    // a schema link reports the href it opens: its route under hash routing, else `#` (the same before and after a hover)
    const route = target !== undefined ? schema?.href?.(target) : undefined
    if (route !== undefined) a.setAttribute('href', route)
    const href = a.getAttribute('href') ?? ''
    const at = where(a)
    const file = target !== undefined ? schema?.fileOf(target) : undefined
    const c: LinkContext = {
      href,
      text: a.textContent ?? '',
      ...(at.entry !== undefined ? { entry: at.entry } : {}),
      ...(at.file !== undefined ? { file: at.file } : {}),
      origin: target !== undefined ? 'schema' : a.classList.contains('lb-rl') ? 'rule' : 'text',
      ...(target !== undefined ? { schema: { entry: target, ...(file !== undefined ? { file } : {}) } } : {}),
    }
    emit(c)
    const o = options()
    if (o?.onClick?.(c, ev)) {
      ev.preventDefault()
      return
    }
    // a routed schema link opened in another tab: the browser follows its href (D-17)
    if (c.schema && href !== '#' && elsewhere(ev)) return
    if (c.schema) {
      ev.preventDefault()
      schema?.open?.(c.schema)
    }
    // a `#…` link (a refused scheme is `#`): the hash is the viewer's, and a host page's anchors are not the author's
    else if (href.startsWith('#')) ev.preventDefault()
    else if (EXTERNAL.test(href)) a.target = o?.target ?? '_blank'
  }
  root.addEventListener('click', onClick)
  return () => root.removeEventListener('click', onClick)
}
