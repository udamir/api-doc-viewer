/**
 * The licence notice of a self-contained bundle (the comparison worker): every package whose code ended up in the
 * bundle, with its version, its declared licence and the full text of its licence and notice files (LICENSE*,
 * LICENCE*, COPYING*, NOTICE*, and licence directories such as protoapi's bundle/LICENSES/ for the .proto files it
 * embeds). MIT, ISC and BSD need the copyright and licence text to travel with copies; Apache-2.0 also its NOTICE.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'

interface Pkg {
  name: string
  version: string
  license: string
  homepage?: string
  dir: string
}

const NOTICE_FILE = /^(licen[cs]e|copying|notice)([-._].*)?$/i

/** the package a bundled module belongs to: the nearest package.json with a name under node_modules */
function packageOf(id: string, cache: Map<string, Pkg | undefined>): Pkg | undefined {
  if (!id.includes(`${sep}node_modules${sep}`)) return undefined
  for (let dir = dirname(id); dir.includes(`${sep}node_modules${sep}`); dir = dirname(dir)) {
    if (cache.has(dir)) return cache.get(dir)
    const f = join(dir, 'package.json')
    if (!existsSync(f)) continue
    const j = JSON.parse(readFileSync(f, 'utf8'))
    // nested package.json files that only set "type" belong to their package
    if (typeof j.name !== 'string' || typeof j.version !== 'string') continue
    const pkg: Pkg = {
      name: j.name,
      version: j.version,
      license: typeof j.license === 'string' ? j.license : (j.license?.type ?? 'UNKNOWN'),
      homepage: typeof j.homepage === 'string' ? j.homepage : undefined,
      dir,
    }
    cache.set(dir, pkg)
    return pkg
  }
  return undefined
}

/** licence and notice files of a package, the top-level ones first, then those in licence directories (two levels down) */
function noticeFiles(dir: string): string[] {
  const out: string[] = []
  const walk = (d: string, depth: number, inLicenses: boolean) => {
    for (const name of readdirSync(d).sort()) {
      if (name === 'node_modules' || name.startsWith('.')) continue
      const p = join(d, name)
      if (statSync(p).isDirectory()) {
        if (depth < 2) walk(p, depth + 1, inLicenses || /^licen[cs]es$/i.test(name))
      } else if (inLicenses || NOTICE_FILE.test(name)) out.push(p)
    }
  }
  walk(dir, 0, false)
  return out.sort((a, b) => a.split(sep).length - b.split(sep).length || a.localeCompare(b))
}

export function thirdPartyNotice(moduleIds: Iterable<string>, title: string): string {
  const cache = new Map<string, Pkg | undefined>()
  const pkgs = new Map<string, Pkg>()
  for (const id of moduleIds) {
    const p = packageOf(id, cache)
    if (p) pkgs.set(`${p.name}@${p.version}`, p)
  }
  const list = [...pkgs.values()].sort((a, b) => a.name.localeCompare(b.name))
  const rule = '-'.repeat(100)
  let text = `${title}\n\nThis file lists the third-party packages bundled in it, with their licences and notices.\n\n`
  text += list.map((p) => `  ${p.name} ${p.version} (${p.license})`).join('\n') + '\n'
  for (const p of list) {
    text += `\n${rule}\n${p.name} ${p.version}\nLicense: ${p.license}${p.homepage ? `\nHomepage: ${p.homepage}` : ''}\n`
    const files = noticeFiles(p.dir)
    if (!files.length) text += '\n(no licence file in the package)\n'
    for (const f of files) text += `\n--- ${relative(p.dir, f).split(sep).join('/')} ---\n\n${readFileSync(f, 'utf8').trimEnd()}\n`
  }
  return text
}

/** a bundler plugin: writes the notice of the modules bundled into the output as an asset */
export function thirdPartyLicenses(fileName: string, title: string) {
  return {
    name: 'third-party-licenses',
    generateBundle(
      this: { emitFile: (f: { type: 'asset'; fileName: string; source: string }) => unknown },
      _o: unknown,
      bundle: Record<string, any>,
    ) {
      const ids = Object.values(bundle).flatMap((c) => (c.type === 'chunk' ? (c.moduleIds ?? Object.keys(c.modules ?? {})) : []))
      this.emitFile({ type: 'asset', fileName, source: thirdPartyNotice(ids, title) })
    },
  }
}
