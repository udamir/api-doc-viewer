/** Links in descriptions: a host decides where they go (a portal's router, a new tab, nowhere). */
import type { LinkRule } from '../core/link-rules'

/** a link of a description that was clicked */
export interface LinkContext {
  /** the link's target as written in the description (`../docs/auth.md`, `https://…`; `#` for a refused scheme) */
  href: string
  text: string
  /** the entry whose description it is (an entry key in a workspace); none in an overview */
  entry?: string
  /** a workspace: the file of that entry, or of the overview shown */
  file?: string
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

/**
 * Follow clicks on the description links under `root`: `where` names the entry and file of a link, `emit` gets each
 * click, then `onClick` may take it over; otherwise an external link opens in `target` (a relative or `#` link in the
 * page itself).
 */
export function followLinks(
  root: HTMLElement,
  options: () => LinkOptions | undefined,
  where: (a: HTMLElement) => { entry?: string; file?: string },
  emit: (c: LinkContext) => void,
): () => void {
  const onClick = (ev: MouseEvent) => {
    const t = (ev.composedPath()[0] ?? ev.target) as Element
    const a = t?.closest?.<HTMLAnchorElement>('a[data-av-link]')
    if (!a || !root.contains(a)) return
    const href = a.getAttribute('href') ?? ''
    const at = where(a)
    const c: LinkContext = {
      href,
      text: a.textContent ?? '',
      ...(at.entry !== undefined ? { entry: at.entry } : {}),
      ...(at.file !== undefined ? { file: at.file } : {}),
    }
    emit(c)
    const o = options()
    if (o?.onClick?.(c, ev)) {
      ev.preventDefault()
      return
    }
    // a refused scheme: nowhere to go
    if (href === '#') ev.preventDefault()
    else if (EXTERNAL.test(href)) a.target = o?.target ?? '_blank'
  }
  root.addEventListener('click', onClick)
  return () => root.removeEventListener('click', onClick)
}
