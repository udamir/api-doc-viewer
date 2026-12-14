/**
 * Which names and refs in a description link to an entry (design.md D-03): code spans, explicit ref links and qualified
 * names only, never plain words. A short name links only inside its own file; a qualified name or a ref links across
 * files; anything ambiguous never links. Pure: built from an outline's entries and the workspace's files.
 */
import { hoistPrefixes, normPath, resolvePath } from './files'
import type { SchemaTarget } from './md-render'
import type { EntryRef } from './types'

/** entry kinds a type name can link to */
export const LINKABLE = new Set(['schema', 'type', 'message', 'messages', 'enums'])

/** the prefix each file's definitions are hoisted under where other files use them, longest first, per file list */
const prefixCache = new WeakMap<readonly { id: string }[], [string, string][]>()
export function prefixesOf(files: readonly { id: string }[]): [string, string][] {
  let p = prefixCache.get(files)
  if (!p) prefixCache.set(files, (p = [...hoistPrefixes(files.map((f) => f.id))].sort((a, b) => b[1].length - a[1].length)))
  return p
}

export interface IndexFile {
  id: string
  path?: string
  title?: string
}
export interface SchemaIndex {
  /** the entry `text` names, read from a description of `file` (a code span's text, or a link's href) */
  resolve(text: string, from: 'code' | 'href', file: string | undefined): SchemaTarget | undefined
}

/** a qualified name: `shop.v1.Order`, `.shop.v1.Order`, `common.Pet` */
export const QUALIFIED = /^\.?[A-Za-z_]\w*(\.[A-Za-z_]\w*)+$/

/** the one entry of a list, else none (none or several: never a wrong link) */
const only = <T>(list: readonly T[] | undefined): T | undefined => (list && list.length === 1 ? list[0] : undefined)

const push = <K, V>(m: Map<K, V[]>, k: K, v: V) => {
  const l = m.get(k)
  if (l) l.push(v)
  else m.set(k, [v])
}

export function schemaIndex(files: readonly IndexFile[] | undefined, entries: Iterable<EntryRef>): SchemaIndex {
  /** file ('' for a single document) → pointer → entries */
  const byPointer = new Map<string, Map<string, EntryRef[]>>()
  /** file → title → linkable entries */
  const byTitle = new Map<string, Map<string, EntryRef[]>>()
  /** Protobuf full name (an entry's subtitle) → linkable entries */
  const byFullName = new Map<string, EntryRef[]>()
  for (const e of entries) {
    const f = e.file ?? ''
    if (!byPointer.has(f)) byPointer.set(f, new Map())
    push(byPointer.get(f)!, e.pointer, e)
    if (!LINKABLE.has(e.kind)) continue
    if (!byTitle.has(f)) byTitle.set(f, new Map())
    push(byTitle.get(f)!, e.title, e)
    if (e.subtitle && QUALIFIED.test(e.subtitle)) push(byFullName, e.subtitle.replace(/^\./, ''), e)
  }
  const fileById = new Map((files ?? []).map((f) => [f.id, f]))

  const target = (e: EntryRef, from: string | undefined): SchemaTarget => {
    const t: SchemaTarget = { entry: e.id, title: e.title }
    if (e.file !== undefined && e.file !== from) {
      t.file = e.file
      const title = fileById.get(e.file)?.title
      if (title) t.fileTitle = title
    }
    return t
  }

  /** a ref's file part, read from `from`: resolved against its path, then matched as an id, a path or a title */
  const fileOf = (head: string, from: string | undefined): string | undefined => {
    if (!files?.length) return undefined
    const base = from !== undefined ? (fileById.get(from)?.path ?? from) : undefined
    if (base !== undefined) {
      let p: string | undefined
      try {
        p = resolvePath(head, base)
      } catch {
        p = undefined
      }
      if (p !== undefined) {
        const hit = files.find((f) => f.id === p) ?? files.find((f) => f.path !== undefined && normPath(f.path) === p)
        if (hit) return hit.id
      }
    }
    // as `parseAddress` matches a file part: an id, a path, the same path normalized, a title (one file only: a
    // title two files share names neither)
    const hit =
      files.find((x) => x.id === head) ??
      files.find((x) => x.path === head) ??
      files.find((x) => x.path !== undefined && normPath(x.path) === normPath(head)) ??
      only(files.filter((x) => x.title === head))
    return hit?.id
  }

  const ref = (t: string, from: string | undefined): EntryRef | undefined => {
    const i = t.indexOf('#')
    const head = t.slice(0, i)
    let pointer = t.slice(i + 1)
    try {
      pointer = decodeURIComponent(pointer)
    } catch {
      return undefined
    }
    const file = head ? fileOf(head, from) : (from ?? '')
    if (file === undefined) return undefined
    return only(byPointer.get(file)?.get(pointer))
  }

  const qualified = (t: string): EntryRef | undefined => {
    const name = t.replace(/^\./, '')
    const found = new Set<EntryRef>(byFullName.get(name) ?? [])
    if (files?.length)
      for (const [file, prefix] of prefixesOf(files)) {
        if (!name.startsWith(`${prefix}.`)) continue
        for (const e of byTitle.get(file)?.get(name.slice(prefix.length + 1)) ?? []) found.add(e)
      }
    return only([...found])
  }

  return {
    resolve(text, from, file) {
      if (!text) return undefined
      if (text.includes('#')) {
        const e = ref(text, file)
        return e && target(e, file)
      }
      if (QUALIFIED.test(text)) {
        const e = qualified(text)
        if (e) return target(e, file)
      }
      // a bare href (`[x](Order)`) is an ordinary relative link: only a code span's short name links
      if (from === 'href') return undefined
      const e = only(byTitle.get(file ?? '')?.get(text))
      return e && target(e, file)
    },
  }
}
