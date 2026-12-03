import type { Pointer } from './types'

export const META = '$diff'

// fast paths: most keys contain neither "~" nor "/" (these run for every pointer segment)
export const escape = (key: string | number): string => {
  const s = typeof key === 'string' ? key : String(key)
  return s.indexOf('~') < 0 && s.indexOf('/') < 0 ? s : s.replace(/~/g, '~0').replace(/\//g, '~1')
}
export const unescape = (seg: string): string => (seg.indexOf('~') < 0 ? seg : seg.replace(/~1/g, '/').replace(/~0/g, '~'))

export const join = (base: Pointer, key: string | number): Pointer => `${base}/${escape(key)}`

export const toPointer = (path: readonly (string | number)[]): Pointer => path.map((s) => `/${escape(s)}`).join('')

export const segments = (p: Pointer): string[] => {
  if (!p) return []
  const parts = p.slice(1).split('/')
  if (p.indexOf('~') >= 0) for (let i = 0; i < parts.length; i++) parts[i] = unescape(parts[i]!)
  return parts
}

export const parent = (p: Pointer): Pointer => p.slice(0, Math.max(0, p.lastIndexOf('/')))

export const lastKey = (p: Pointer): string => unescape(p.slice(p.lastIndexOf('/') + 1))

/**
 * A member a document has: its own, never one inherited from the prototype (`__proto__`, `constructor`, `toString`
 * name members only when the document has them).
 */
export const own = (o: unknown, k: string | number): any =>
  o !== null && typeof o === 'object' && Object.hasOwn(o, k) ? (o as any)[k] : undefined

/**
 * Sets a member as data. A key from a document can be `__proto__`: assigned, it would replace the object's prototype
 * (or, on a prototype reached through it, pollute every object); it is defined as an own member instead.
 */
export function setOwn(o: object, k: string | number, v: unknown): void {
  if (k === '__proto__') Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true })
  else (o as any)[k] = v
}

export function get(root: unknown, p: Pointer): unknown {
  if (!p) return root
  let v: any = root
  for (const s of segments(p)) {
    if (v === null || typeof v !== 'object' || !Object.hasOwn(v, s)) return undefined
    v = v[s]
  }
  return v
}

/** `#/components/schemas/Pet` -> `/components/schemas/Pet`; undefined for external refs. */
export function refToPointer(ref: string): Pointer | undefined {
  if (!ref.startsWith('#')) return undefined
  const frag = ref.slice(1)
  try {
    return decodeURIComponent(frag)
  } catch {
    return frag
  }
}

export const isObject = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** own keys of a merged-document object, without the diff meta key */
export const keysOf = (v: unknown): string[] => (isObject(v) ? Object.keys(v).filter((k) => k !== META) : [])

/** anchors of a document ($anchor, $dynamicAnchor, draft-06/07 `$id: "#name"`) and the $recursiveAnchor / $id resources */
interface Anchors {
  named: Map<string, Pointer>
  dynamic: Map<string, Pointer[]>
  recursive: Set<Pointer>
  resources: Set<Pointer>
}
const anchorMemo = new WeakMap<object, Anchors>()
function anchorsOf(root: unknown): Anchors {
  if (typeof root !== 'object' || root === null) return { named: new Map(), dynamic: new Map(), recursive: new Set(), resources: new Set() }
  let a = anchorMemo.get(root)
  if (a) return a
  a = { named: new Map(), dynamic: new Map(), recursive: new Set(), resources: new Set() }
  const stack: [unknown, Pointer][] = [[root, '']]
  while (stack.length) {
    const [v, p] = stack.pop()!
    if (Array.isArray(v)) {
      v.forEach((x, i) => typeof x === 'object' && x !== null && stack.push([x, join(p, i)]))
      continue
    }
    if (!isObject(v)) continue
    if (typeof v.$anchor === 'string') a.named.set(v.$anchor, p)
    if (typeof v.$id === 'string' && v.$id.startsWith('#')) a.named.set(v.$id.slice(1), p)
    if (typeof v.$id === 'string' && !v.$id.startsWith('#')) a.resources.add(p)
    if (typeof v.$dynamicAnchor === 'string') {
      a.named.set(v.$dynamicAnchor, p)
      ;(a.dynamic.get(v.$dynamicAnchor) ?? a.dynamic.set(v.$dynamicAnchor, []).get(v.$dynamicAnchor)!).push(p)
    }
    if (v.$recursiveAnchor === true) a.recursive.add(p)
    for (const k in v) if (k !== META && typeof v[k] === 'object' && v[k] !== null) stack.push([v[k], join(p, k)])
  }
  anchorMemo.set(root, a)
  return a
}

/** a schema reference of any kind: `$ref`, `$dynamicRef`, `$recursiveRef` (local only) */
export const schemaRefOf = (v: unknown): string | undefined => {
  if (!isObject(v)) return undefined
  for (const k of ['$ref', '$dynamicRef', '$recursiveRef'])
    if (typeof v[k] === 'string' && (v[k] as string).startsWith('#')) return k === '$ref' ? v[k] : `${k}:${v[k]}`
  return undefined
}

/**
 * The pointer a local reference names: a JSON pointer (`#/$defs/A`), a plain-name anchor (`#seller`), a dynamic anchor
 * (`$dynamicRef:#node`) or the recursive anchor (`$recursiveRef:#`, the nearest enclosing schema with
 * `$recursiveAnchor: true`, else the resource root). `at` is where the reference sits.
 */
export function resolveRef(root: unknown, ref: string, at: Pointer = ''): Pointer | undefined {
  const kind = ref.startsWith('$dynamicRef:') ? 'dynamic' : ref.startsWith('$recursiveRef:') ? 'recursive' : 'ref'
  const r = kind === 'ref' ? ref : ref.slice(ref.indexOf(':') + 1)
  if (!r.startsWith('#')) return undefined
  const frag = r.slice(1)
  const enclosing = (set: Set<Pointer> | Pointer[]) => {
    const list = [...set]
    for (let p = at; ; p = parent(p)) {
      if (list.includes(p)) return p
      if (!p) return undefined
    }
  }
  if (kind === 'recursive' && frag === '') {
    const a = anchorsOf(root)
    return enclosing(a.recursive) ?? enclosing(a.resources) ?? ''
  }
  if (frag === '' || frag.startsWith('/')) return refToPointer(r)
  const a = anchorsOf(root)
  if (kind === 'dynamic') {
    const d = a.dynamic.get(frag)
    if (d?.length) return enclosing(d) ?? d[0]
  }
  return a.named.get(frag)
}
