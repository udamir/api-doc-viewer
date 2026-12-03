import { join, setOwn } from '../core/pointer'
import type { Pointer } from '../core/types'

/** declarations are visited first, so a shared object gets its declaration as the reference target */
const FIRST = ['components', '$defs', 'definitions']

/**
 * Turns an object graph back into a JSON document with local references. Documents that come as objects (from a
 * dereferencing parser or a host) or from YAML anchors can share objects and contain real cycles; everything after
 * the input boundary (api-smart-diff, the diff index, slices, rows) works on references. An object met again — on the
 * current path (a cycle) or as an already copied shared subtree — becomes `{ $ref: "#<pointer of its first copy>" }`.
 * Small shared leaves (no nested objects) are copied instead, so reused `{ type: "string" }` does not turn into a
 * reference. Iterative, linear in the number of distinct objects. Returns the input itself when nothing is shared.
 */
export function decycle(doc: unknown): { doc: unknown; refs: number } {
  if (typeof doc !== 'object' || doc === null) return { doc, refs: 0 }
  const first = new Map<object, Pointer>()
  let refs = 0
  const isLeaf = (o: object) => {
    for (const v of Array.isArray(o) ? o : Object.values(o)) if (typeof v === 'object' && v !== null) return false
    return true
  }
  const copyOf = (o: object): any => (Array.isArray(o) ? new Array(o.length) : {})
  const out = copyOf(doc)
  first.set(doc, '')
  // declarations own their objects: a shared object becomes a reference to its declaration, as before dereferencing
  const d = doc as Record<string, any>
  const declare = (map: unknown, base: Pointer) => {
    if (typeof map !== 'object' || map === null || Array.isArray(map)) return
    for (const [k, v] of Object.entries(map)) if (typeof v === 'object' && v !== null && !first.has(v)) first.set(v, join(base, k))
  }
  if (typeof d.components === 'object' && d.components)
    for (const [sec, map] of Object.entries(d.components)) declare(map, join('/components', sec))
  declare(d.$defs, '/$defs')
  declare(d.definitions, '/definitions')
  type Frame = { src: any; dst: any; ptr: Pointer; keys: (string | number)[]; i: number }
  const keysOf = (o: any, ptr: Pointer): (string | number)[] => {
    if (Array.isArray(o)) return o.map((_, i) => i)
    const ks = Object.keys(o)
    return ptr === '' ? [...FIRST.filter((k) => Object.hasOwn(o, k)), ...ks.filter((k) => !FIRST.includes(k))] : ks
  }
  const stack: Frame[] = [{ src: doc, dst: out, ptr: '', keys: keysOf(doc, ''), i: 0 }]
  while (stack.length) {
    const f = stack[stack.length - 1]!
    if (f.i >= f.keys.length) {
      stack.pop()
      continue
    }
    const k = f.keys[f.i++]!
    const v = f.src[k]
    if (typeof v !== 'object' || v === null) {
      setOwn(f.dst, k, v)
      continue
    }
    const ptr = join(f.ptr, k)
    const seen = first.get(v)
    // the object's own (first or declared) location is copied; anywhere else it is a reference
    if (seen !== undefined && seen !== ptr && !isLeaf(v)) {
      setOwn(f.dst, k, { $ref: `#${seen}` })
      refs++
      continue
    }
    if (seen === undefined) first.set(v, ptr)
    const c = copyOf(v)
    setOwn(f.dst, k, c)
    stack.push({ src: v, dst: c, ptr, keys: keysOf(v, ptr), i: 0 })
  }
  return refs ? { doc: out, refs } : { doc, refs: 0 }
}
