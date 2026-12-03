// The .proto text of a Protobuf entry, for the Source panel next to a documentation case: the declaration as written
// (with the comments right above it) instead of the protoapi document the viewer reads.
//   rpc      the rpc statement inside its service, then its request and response messages
//   message  the message block (a nested one found inside its parent); enum the same
//   extension the extend block that declares it
//   file     the whole file
import type { EntryRef } from '../../src/core/types'

/** [start, end) of the block that opens at `open` (the index of `{`), skipping strings and comments */
function blockEnd(t: string, open: number): number {
  let depth = 0
  for (let i = open; i < t.length; i++) {
    const ch = t[i]!
    if (ch === '/' && t[i + 1] === '/') {
      i = t.indexOf('\n', i)
      if (i < 0) return t.length
      continue
    }
    if (ch === '/' && t[i + 1] === '*') {
      i = t.indexOf('*/', i + 2)
      if (i < 0) return t.length
      i++
      continue
    }
    if (ch === '"' || ch === "'") {
      const q = ch
      for (i++; i < t.length && t[i] !== q; i++) if (t[i] === '\\') i++
      continue
    }
    if (ch === '{') depth++
    else if (ch === '}' && --depth === 0) return i + 1
  }
  return t.length
}

/** the start of a declaration together with the `//` comment lines right above it */
function withComments(t: string, at: number): number {
  let start = t.lastIndexOf('\n', at - 1) + 1
  for (;;) {
    const prevEnd = start - 1
    if (prevEnd < 0) return start
    const prevStart = t.lastIndexOf('\n', prevEnd - 1) + 1
    const line = t.slice(prevStart, prevEnd)
    if (/^\s*\/\//.test(line)) start = prevStart
    else return start
  }
}

/** remove the indentation the lines share */
function dedent(s: string): string {
  const lines = s.replace(/\s+$/, '').split('\n')
  const ind = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^\s*/)![0].length))
  return lines.map((l) => l.slice(Number.isFinite(ind) ? ind : 0)).join('\n')
}

/** a `kind Name {` block inside [from, to) of a text: [declaration start with comments, block end] */
function findBlock(t: string, kind: string, name: string, from = 0, to = t.length): [number, number] | undefined {
  // a proto2 group declares a message too: `optional group Name = 15 {`
  // edition 2024 symbol visibility: `export message`, `local enum`
  const vis = '((export|local)\\s+)?'
  const re =
    kind === 'message'
      ? new RegExp(`(^|[\\s{;])(${vis}message\\s+${name}|(optional|required|repeated)\\s+group\\s+${name}\\s*=\\s*\\d+)\\s*\\{`, 'g')
      : new RegExp(`(^|[\\s{;])${vis}${kind}\\s+${name}\\s*\\{`, 'g')
  re.lastIndex = from
  // only declarations at this block's own level: skip ones inside nested blocks
  let depthAt = from
  let depth = 0
  for (let m = re.exec(t); m && m.index < to; m = re.exec(t)) {
    const at = m.index + m[1]!.length
    for (; depthAt < at; depthAt++) {
      if (t[depthAt] === '{') depth++
      else if (t[depthAt] === '}') depth--
    }
    if (depth !== 0) continue
    const open = t.indexOf('{', at)
    return [withComments(t, at), blockEnd(t, open)]
  }
  return undefined
}

/** a message or enum by its full name (package.Outer.Inner) in a file */
function typeBlock(t: string, kind: 'message' | 'enum', fqn: string, pkg: string): string | undefined {
  const path = (pkg && fqn.startsWith(pkg + '.') ? fqn.slice(pkg.length + 1) : fqn).split('.')
  let from = 0
  let to = t.length
  let found: [number, number] | undefined
  for (let i = 0; i < path.length; i++) {
    const k = i === path.length - 1 ? kind : 'message'
    found = findBlock(t, k, path[i]!, from, to)
    if (!found) return undefined
    from = t.indexOf('{', found[0] + 1) + 1
    to = found[1] - 1
  }
  return found ? dedent(t.slice(found[0], found[1])) : undefined
}

const fileOf = (doc: any, ptr: string): string | undefined => {
  const parts = ptr
    .split('/')
    .slice(1)
    .map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'))
  let v = doc
  for (const p of parts) v = v?.[p]
  return typeof v?.file === 'string' ? v.file : undefined
}

export function protoSource(files: Record<string, string>, doc: any, e: EntryRef): string | undefined {
  const pkgOf = (f: string) => String(doc?.files?.[f]?.package ?? '')
  if (e.kind === 'file') return files[e.title]?.replace(/\s+$/, '')
  if (e.kind === 'rpc') {
    const [, svc, method] = e.pointer.match(/^\/services\/([^/]+)\/methods\/([^/]+)$/) ?? []
    const def = doc?.services?.[svc!]
    const t = def && files[def.file]
    if (!t) return undefined
    const sb = findBlock(t, 'service', String(def.title))
    if (!sb) return undefined
    const body = t.slice(t.indexOf('{', sb[0]) + 1, sb[1] - 1)
    const m = new RegExp(`(^|[\\s;}])rpc\\s+${method}\\s*\\(`).exec(body)
    if (!m) return undefined
    const at = m.index + m[1]!.length
    // the statement ends at its `;`, or at the end of its options block
    const semi = body.indexOf(';', at)
    const brace = body.indexOf('{', at)
    const end = brace >= 0 && (semi < 0 || brace < semi) ? blockEnd(body, brace) : semi + 1
    const rpc = dedent(body.slice(withComments(body, at), end))
    const head = t.slice(sb[0], t.indexOf('{', sb[0]) + 1).trim()
    const out = [
      `${head}\n${rpc
        .split('\n')
        .map((l) => '  ' + l)
        .join('\n')}\n}`,
    ]
    // the messages it sends and returns (the ones declared in the user's files)
    for (const side of ['request', 'response']) {
      const ref = def.methods?.[method!]?.[side]?.schema?.$ref
      const fqn = typeof ref === 'string' ? ref.replace('#/components/messages/', '') : undefined
      const mf = fqn && doc?.components?.messages?.[fqn]?.file
      const block = fqn && mf && files[mf] ? typeBlock(files[mf], 'message', fqn, pkgOf(mf)) : undefined
      if (block && !out.includes(block)) out.push(block)
    }
    return out.join('\n\n')
  }
  if (e.kind === 'messages' || e.kind === 'enums') {
    const fqn = e.pointer.split('/').pop()!
    const f = fileOf(doc, e.pointer)
    return f && files[f] ? typeBlock(files[f], e.kind === 'messages' ? 'message' : 'enum', fqn, pkgOf(f)) : undefined
  }
  if (e.kind === 'extensions') {
    const f = fileOf(doc, e.pointer)
    const t = f && files[f]
    if (!t) return undefined
    // the extend block that declares the entry's fields
    const name = (e.members?.[0] ?? e.pointer).split('/').pop()!.split('.').pop()!
    const re = /(^|[\s;}])extend\s+[\w.]+\s*\{/g
    for (let m = re.exec(t); m; m = re.exec(t)) {
      const at = m.index + m[1]!.length
      const end = blockEnd(t, t.indexOf('{', at))
      if (new RegExp(`\\b${name}\\s*=`).test(t.slice(at, end))) return dedent(t.slice(withComments(t, at), end))
    }
  }
  return undefined
}
