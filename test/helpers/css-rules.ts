// A small scan of a stylesheet for the CSS tests (api-viewer-next#008): its style rules with the at-rule preludes
// around them and their declarations (comments and string contents removed). The same scan as adaptive-css.test.ts.
import fs from 'node:fs'
import path from 'node:path'

export interface Rule {
  file: string
  /** the at-rule preludes around it, outermost first (`@container av (width < 640px)`) */
  at: string[]
  selectors: string[]
  /** property → value */
  decls: Record<string, string>
}

export function scanCss(file: string): Rule[] {
  const css = fs
    .readFileSync(path.join(process.cwd(), file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, '""')
  const rules: Rule[] = []
  const stack: { prelude: string; at: boolean; body: string }[] = []
  let buf = ''
  const decls = (body: string) => {
    const out: Record<string, string> = {}
    for (const part of body.split(';')) {
      const i = part.indexOf(':')
      if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim()
    }
    return out
  }
  for (const ch of css) {
    if (ch === '{') {
      const prelude = buf.trim().replace(/\s+/g, ' ')
      buf = ''
      stack.push({ prelude, at: prelude.startsWith('@'), body: '' })
    } else if (ch === '}') {
      const top = stack.pop()!
      const rest = buf.trim()
      if (!top.at && !/^(from|to|[\d.]+%)$/.test(top.prelude) && !stack.some((s) => /^@(-\w+-)?keyframes/.test(s.prelude))) {
        rules.push({
          file,
          at: stack.filter((s) => s.at).map((s) => s.prelude),
          selectors: top.prelude.split(/,(?![^(]*\))/).map((s) => s.trim()),
          decls: decls(top.body + rest),
        })
      }
      buf = ''
    } else if (ch === ';' && stack.length && !stack[stack.length - 1]!.at) {
      stack[stack.length - 1]!.body += `${buf};`
      buf = ''
    } else buf += ch
  }
  return rules
}
