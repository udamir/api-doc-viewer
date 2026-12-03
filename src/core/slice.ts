import { get, isObject, join, own, refToPointer, resolveRef, segments, setOwn } from './pointer'
import type { Pointer } from './types'

/** root members that hold the large maps; everything else at the root (info, servers, security, tags, version markers) is kept */
const BIG = new Set([
  'paths',
  'webhooks',
  'components',
  'channels',
  'operations',
  'services',
  'queries',
  'mutations',
  'subscriptions',
  'files',
  '$defs',
  'definitions',
])

/**
 * A subtree that was not copied: `{ "$stub": 1 }`, loaded on demand. Its pointer is where it sits in the document, so
 * the marker carries nothing else (a frontier of a huge entity can hold thousands of them).
 */
export const STUB = '$stub'
export type Stub = { [STUB]: 1 }
export const isStub = (v: unknown): v is Stub => isObject(v) && v[STUB] === 1
/** an object with a stubbed member (its own scalar keywords are present, some containers are not) */
export const hasStubMember = (v: unknown): boolean => {
  if (!isObject(v)) return false
  for (const k of Object.keys(v)) if (isStub(v[k])) return true
  return false
}

/** containers copied per slice: about 1,500-3,000 schema nodes, a few hundred KB */
export const SLICE_BUDGET = 4_000

export interface SliceResult {
  doc: unknown
  /** pointers of every copied container (marks are sent for their direct children) */
  copied: Set<Pointer>
  /** pointers replaced by stubs */
  stubs: Pointer[]
  /** every root copied from: the requested pointers and the reference targets found */
  roots: Pointer[]
  /** root members kept whole by reference (info, servers, security, tags): their marks belong to every entry */
  shared?: Pointer[]
}

/** small containers (arrays of scalars, objects of scalars) are copied whole with their parent: enum, required, examples, deprecation */
function isSmall(v: unknown): boolean {
  if (Array.isArray(v)) {
    if (v.length > 200) return false
    for (const x of v) if (typeof x === 'object' && x !== null) return false
    return true
  }
  if (!isObject(v)) return true
  let n = 0
  for (const k in v) {
    if (++n > 24) return false
    if (k === '$diff') continue
    const x = v[k]
    if (typeof x === 'object' && x !== null) return false
  }
  return true
}

/** the skeleton of containers from the root to `ptr` (each a shallow container with only the path member) */
function skeleton(out: any, doc: any, ptr: Pointer): { parent: any; key: string } | undefined {
  const segs = segments(ptr)
  if (!segs.length) return undefined
  let t = out
  let s = doc
  for (let i = 0; i < segs.length - 1; i++) {
    const k = segs[i]!
    s = own(s, k)
    if (s === undefined || s === null || typeof s !== 'object') return undefined
    if (own(t, k) === undefined || isStub(own(t, k))) setOwn(t, k, Array.isArray(s) ? [] : {})
    t = own(t, k)
  }
  return { parent: t, key: segs[segs.length - 1]! }
}

/**
 * The part of a document one entry needs, at the same pointers, within a budget: the roots (the entry and pointers the
 * adapter names), then the targets of local `$ref`s found on the way, copied breadth first. Containers beyond the
 * budget become stubs, so a huge operation (a large entity in request and response) costs the main thread only its
 * top levels until the user expands deeper (docs/architecture/03 §3.4.2).
 */
export function sliceDocument(doc: unknown, roots: Pointer[], budget = SLICE_BUDGET, rootMembers = true): SliceResult {
  if (!isObject(doc)) return { doc, copied: new Set(['']), stubs: [], roots: [''] }
  const out: Record<string, unknown> = {}
  if (rootMembers) for (const k of Object.keys(doc)) if (!BIG.has(k)) setOwn(out, k, doc[k])
  const copied = new Set<Pointer>()
  const stubs: Pointer[] = []
  // root members kept by reference (info, servers, security, tags) are part of every slice: their marks travel too
  if (rootMembers) {
    const walk = (v: unknown, p: Pointer, depth: number) => {
      if (typeof v !== 'object' || v === null || depth > 6) return
      copied.add(p)
      if (Array.isArray(v)) v.forEach((x, i) => walk(x, join(p, i), depth + 1))
      else for (const k of Object.keys(v)) if (k !== '$diff') walk((v as any)[k], join(p, k), depth + 1)
    }
    for (const k of Object.keys(out)) walk(out[k], join('', k), 0)
    // the root itself, so marks on scalar root members (an AsyncAPI defaultContentType replaced) travel too
    copied.add('')
  }
  const shared = rootMembers ? Object.keys(out).map((k) => join('', k)) : undefined
  const queuedRoots = new Set<Pointer>()
  type Item = { src: any; parent: any; key: string | number; ptr: Pointer }
  const queue: Item[] = []
  let head = 0
  const addRoot = (p: Pointer) => {
    if (queuedRoots.has(p)) return
    queuedRoots.add(p)
    const v = get(doc, p)
    if (v === undefined) return
    // the root itself: its members are copied into `out` (the large maps only through the references that reach them)
    if (p === '') return void queue.push({ src: v, parent: undefined, key: '', ptr: '' })
    const sk = skeleton(out, doc, p)
    if (!sk) return
    if (typeof v !== 'object' || v === null) setOwn(sk.parent, sk.key, v)
    else queue.push({ src: v, parent: sk.parent, key: sk.key, ptr: p })
  }
  for (const r of roots) addRoot(r)
  let left = budget
  while (head < queue.length) {
    const { src, parent, key, ptr } = queue[head++]!
    if (left <= 0) {
      if (own(parent, key) === undefined || isStub(own(parent, key))) {
        setOwn(parent, key, { [STUB]: 1 })
        stubs.push(ptr)
      }
      continue
    }
    left--
    copied.add(ptr)
    const isRoot = ptr === ''
    const copy: any = isRoot ? out : Array.isArray(src) ? new Array(src.length) : {}
    if (!isRoot) setOwn(parent, key, copy)
    const visit = (k: string | number, v: unknown) => {
      // diff meta travels as marks with the slice; replaced values in it can be whole subtrees
      if (k === '$diff') return
      if (isRoot && BIG.has(k as string)) return
      if (typeof v !== 'object' || v === null) {
        setOwn(copy, k, v)
        if ((k === '$ref' || k === '$dynamicRef' || k === '$recursiveRef') && typeof v === 'string') {
          const target = k === '$ref' && v.startsWith('#/') ? refToPointer(v) : resolveRef(doc, k === '$ref' ? v : `${k}:${v}`, ptr)
          if (target !== undefined && !copied.has(target)) addRoot(target)
        }
      } else if (isSmall(v)) {
        setOwn(copy, k, v)
        if (!Array.isArray(v)) {
          copied.add(join(ptr, k))
          for (const rk of ['$ref', '$dynamicRef', '$recursiveRef']) {
            const ref = (v as any)[rk]
            if (typeof ref !== 'string') continue
            const target =
              rk === '$ref' && ref.startsWith('#/')
                ? refToPointer(ref)
                : resolveRef(doc, rk === '$ref' ? ref : `${rk}:${ref}`, join(ptr, k))
            if (target !== undefined) addRoot(target)
          }
        } else if (Array.isArray(v)) copied.add(join(ptr, k))
      } else {
        // reserve the key now, so the copy keeps the document's member order when the value is attached later
        if (own(copy, k) === undefined) setOwn(copy, k, undefined)
        queue.push({ src: v, parent: copy, key: k, ptr: join(ptr, k) })
      }
    }
    if (Array.isArray(src)) for (let i = 0; i < src.length; i++) visit(i, src[i])
    else for (const k of Object.keys(src)) visit(k, (src as any)[k])
  }
  return { doc: out, copied, stubs, roots: [...queuedRoots], shared }
}

/** grafts a fetched slice into the main thread's slice: members that are missing or stubs are replaced */
export function graft(target: any, source: any): void {
  if (typeof source !== 'object' || source === null) return
  for (const k of Object.keys(source)) {
    const s = source[k]
    const t = own(target, k)
    if (t === undefined || isStub(t)) setOwn(target, k, s)
    else if (isStub(s)) continue
    else if (typeof s === 'object' && s !== null && typeof t === 'object' && t !== null) graft(t, s)
  }
}
