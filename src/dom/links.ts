/** Links in descriptions: a host decides where they go (a portal's router, a new tab, nowhere). */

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
  /** where absolute http(s) links open (default '_blank', with rel="noopener noreferrer") */
  target?: '_blank' | '_self'
  /** a click on a description link: return true when the host handled it (the browser then does nothing) */
  onClick?(c: LinkContext, e: MouseEvent): boolean
}

const ABSOLUTE = /^https?:\/\//i

/**
 * Follow clicks on the description links under `root`: `where` names the entry and file of a link, `emit` gets each
 * click, then `onClick` may take it over; otherwise an absolute link opens in `target`.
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
    else if (ABSOLUTE.test(href)) a.target = o?.target ?? '_blank'
  }
  root.addEventListener('click', onClick)
  return () => root.removeEventListener('click', onClick)
}
