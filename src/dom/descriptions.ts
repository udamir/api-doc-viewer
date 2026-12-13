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
/** an href that may name an entry: a ref, a qualified name or a bare name (a URL or a path never does) */
const REF_LIKE = /^(?:[^#]*#.*|\.?[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)$/

export function createDescriptions(session: Session, mode: () => Mode, report: (e: DescriptionProblem) => void): Descriptions {
  const cache = new Map<string, string>()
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
        if (from === 'code' ? disableSchemaLinks : !REF_LIKE.test(t)) return undefined
        return indexOf(m)?.resolve(t, from, file) ?? undefined
      },
    })

  const offReady = session.on('ready', () => {
    cache.clear()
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
          if (cache.size >= MAX_CACHED) cache.clear()
          cache.set(key, html)
        }
        return html
      }
    },
    setLinks(links) {
      rules = compileLinkRules(links?.rules, { report: (p) => later({ kind: 'link-rule', message: p.message }) })
      disableSchemaLinks = links?.disableSchemaLinks ?? false
      cache.clear()
    },
    clear() {
      cache.clear()
      index = undefined
    },
    destroy() {
      offReady()
      cache.clear()
      index = undefined
    },
  }
}
