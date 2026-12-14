/**
 * The shell's one description renderer (design.md D-14): Markdown through `renderMarkdown` with the shell's link rules
 * and schema links, cached by (generation, mode, file, text). The schema index is built lazily, once per (generation,
 * mode), and only when a description has a code span or a ref-like href.
 */
import { type CompiledRules, compileLinkRules } from '../core/link-rules'
import { renderMarkdown, type SchemaTarget } from '../core/md-render'
import { type SchemaIndex, schemaIndex } from '../core/schema-index'
import type { Mode, Session } from '../session/session'
import type { LinkOptions } from './links'

export interface Descriptions {
  /** the renderer for descriptions of `file` in the mode shown (cached) */
  forFile(file: string | undefined): (markdown: string) => string
  /** new link options: rules compiled again (problems reported in a microtask), the cache cleared */
  setLinks(links: LinkOptions | undefined): void
  clear(): void
  destroy(): void
}

export type DescriptionProblem = { kind: 'link-rule' | 'lines'; message: string }

/** cached HTML at most; the cache is cleared when full */
const MAX_CACHED = 10_000
/** the cache's text and HTML together at most, in UTF-16 code units (about 16 MB); the cache is cleared past it */
const MAX_CACHED_CHARS = 8_000_000
/** an href that may name an entry: a ref, a qualified name or a bare name (a URL or a path never does) */
const REF_LIKE = /^(?:[^#]*#.*|\.?[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)$/
/** a URL with a scheme (`https:`, `mailto:`) or `//host`: never an entry, even with a fragment */
const URL_LIKE = /^(?:[A-Za-z][A-Za-z\d+.-]*:|[\\/]{2})/

export function createDescriptions(session: Session, mode: () => Mode, report: (e: DescriptionProblem) => void): Descriptions {
  const cache = new Map<string, string>()
  /** the cache's keys and HTML, in UTF-16 code units */
  let chars = 0
  let rules: CompiledRules | undefined
  let disableSchemaLinks = false
  /** the index of one (generation, mode); undefined: not built yet; null: its build failed */
  let index: { key: string; idx: SchemaIndex | null } | undefined
  let failed = ''

  // problems go out in a microtask, so a host that subscribes right after creating the shell still hears them
  const later = (e: DescriptionProblem) => queueMicrotask(() => report(e))

  const generation = () => session.info?.generation ?? 0

  const indexOf = (m: Mode): SchemaIndex | null => {
    const key = `${generation()}\u0000${m}`
    if (index?.key === key) return index.idx
    let idx: SchemaIndex | null = null
    try {
      const o = session.outline(m)
      idx = o ? schemaIndex(session.info?.files, o.entries.values()) : null
    } catch (err) {
      // a broken outline: no schema links for this (generation, mode), said once
      if (failed !== key) later({ kind: 'lines', message: `schema links: ${err instanceof Error ? err.message : String(err)}` })
      failed = key
    }
    index = { key, idx }
    return idx
  }

  const render = (file: string | undefined, m: Mode, text: string): string =>
    renderMarkdown(text, {
      ...(rules?.size ? { rules } : {}),
      resolve: (t: string, from: 'code' | 'href'): SchemaTarget | undefined => {
        if (from === 'code' ? disableSchemaLinks : !REF_LIKE.test(t) || URL_LIKE.test(t)) return undefined
        return indexOf(m)?.resolve(t, from, file) ?? undefined
      },
    })

  const clear = () => {
    cache.clear()
    chars = 0
  }
  const offReady = session.on('ready', () => {
    clear()
    index = undefined
  })

  return {
    forFile(file) {
      return (text) => {
        const m = mode()
        const key = `${generation()}\u0000${m}\u0000${file ?? ''}\u0000${text}`
        let html = cache.get(key)
        if (html === undefined) {
          html = render(file, m, text)
          const size = key.length + html.length
          if (cache.size >= MAX_CACHED || chars + size > MAX_CACHED_CHARS) clear()
          cache.set(key, html)
          chars += size
        }
        return html
      }
    },
    setLinks(links) {
      rules = compileLinkRules(links?.rules, { report: (p) => later({ kind: 'link-rule', message: p.message }) })
      disableSchemaLinks = links?.disableSchemaLinks ?? false
      clear()
    },
    clear() {
      clear()
      index = undefined
    },
    destroy() {
      offReady()
      clear()
      index = undefined
    },
  }
}
