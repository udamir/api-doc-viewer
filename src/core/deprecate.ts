// Deprecated names of options, attributes and methods (0.3.5: every boolean option defaults to false, so the ones that
// defaulted to true were renamed to their opposite). The old names still work; each warns once, outside production.

const warned = new Set<string>()

/** whether the host runs in production (`process.env.NODE_ENV`, where there is one): no warnings there */
function production(): boolean {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
  return env?.NODE_ENV === 'production'
}

/** warn once that `name` is deprecated in favour of `instead` */
export function deprecated(name: string, instead: string): void {
  if (warned.has(name) || production()) return
  warned.add(name)
  console.warn(`api-doc-viewer: \`${name}\` is deprecated, use \`${instead}\` (the opposite value).`)
}

/**
 * The value of a boolean option renamed to its opposite: the new name when given, else the old one inverted (with a
 * warning), else undefined
 */
export function inverted<T extends object>(o: T, now: keyof T & string, old: keyof T & string, owner: string): boolean | undefined {
  const v = o[now] as unknown
  if (typeof v === 'boolean') return v
  const w = o[old] as unknown
  if (typeof w === 'boolean') {
    deprecated(`${owner}.${old}`, `${owner}.${now}`)
    return !w
  }
  return undefined
}
