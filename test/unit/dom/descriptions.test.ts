// Descriptions: the shell's one cached description renderer (design.md D-14): switches, the cache and the lazy index.
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { createDescriptions } from '../../../src/dom/descriptions'
import { createSession, type Session } from '../../../src/session/session'

// counters around the two modules the renderer is built from
const calls = vi.hoisted(() => ({ render: 0, index: 0 }))
vi.mock('../../../src/core/md-render', async (orig) => {
  const m = await orig<typeof import('../../../src/core/md-render')>()
  return {
    ...m,
    renderMarkdown: (...a: Parameters<typeof m.renderMarkdown>) => {
      calls.render++
      return m.renderMarkdown(...a)
    },
  }
})
vi.mock('../../../src/core/schema-index', async (orig) => {
  const m = await orig<typeof import('../../../src/core/schema-index')>()
  return {
    ...m,
    schemaIndex: (...a: Parameters<typeof m.schemaIndex>) => {
      calls.index++
      return m.schemaIndex(...a)
    },
  }
})

const doc = (schemas: string[]) => ({
  document: {
    openapi: '3.1.0',
    info: { title: 'T', version: '1' },
    paths: {},
    components: { schemas: Object.fromEntries(schemas.map((n) => [n, { type: 'object' }])) },
  },
})
const sessions: Session[] = []
const open = async (schemas = ['Pet']) => {
  const s = createSession(doc(schemas), { worker: false })
  sessions.push(s)
  await s.whenReady()
  return s
}
afterEach(() => {
  for (const s of sessions.splice(0)) s.destroy()
  calls.render = 0
  calls.index = 0
})
const els = (html: string) => {
  const d = document.createElement('div')
  d.innerHTML = html
  return d
}
const TEXT = '`Pet` and [P](#/components/schemas/Pet) and BLR-11'

describe('T-17 switches and defaults', () => {
  it('t17 by default a code span naming a schema links; a ticket id stays plain without rules', async () => {
    const s = await open()
    const d = createDescriptions(
      s,
      () => 'after',
      () => {},
    )
    const root = els(d.forFile(undefined)(TEXT))
    const links = [...root.querySelectorAll('a.lb-sl')]
    expect(links).toHaveLength(2)
    expect(links.map((a) => a.getAttribute('data-entry'))).toEqual(['schema Pet', 'schema Pet'])
    expect(links[0]!.querySelector('code')).not.toBeNull()
    expect(root.querySelector('a.lb-rl')).toBeNull()
    expect(root.textContent).toContain('BLR-11')
  })
  it('t17 disableSchemaLinks turns code spans plain; an explicit ref link still links', async () => {
    const s = await open()
    const d = createDescriptions(
      s,
      () => 'after',
      () => {},
    )
    d.setLinks({ disableSchemaLinks: true } as any)
    const root = els(d.forFile(undefined)(TEXT))
    const links = [...root.querySelectorAll('a.lb-sl')]
    expect(links).toHaveLength(1)
    expect(links[0]!.textContent).toBe('P')
    expect(root.querySelector('a.lb-sl code')).toBeNull()
    expect(root.querySelectorAll('code')).toHaveLength(1)
  })
  it('t17 link rules apply through setLinks', async () => {
    const s = await open()
    const d = createDescriptions(
      s,
      () => 'after',
      () => {},
    )
    d.setLinks({ rules: [{ pattern: '\\bBLR-\\d+\\b', href: 'https://yt.example.com/issue/$0' }] } as any)
    const a = els(d.forFile(undefined)(TEXT)).querySelector('a.lb-rl')!
    expect(a.getAttribute('href')).toBe('https://yt.example.com/issue/BLR-11')
  })
  it('t10 rule problems are reported once, in a microtask', async () => {
    const s = await open()
    const seen: { kind: string; message: string }[] = []
    const d = createDescriptions(
      s,
      () => 'after',
      (e) => seen.push(e),
    )
    d.setLinks({ rules: [{ pattern: '(', href: 'x' }] } as any)
    expect(seen).toHaveLength(0)
    await Promise.resolve()
    expect(seen).toHaveLength(1)
    expect(seen[0]!.kind).toBe('link-rule')
    d.forFile(undefined)('BLR-1')
    d.forFile(undefined)('BLR-2')
    await Promise.resolve()
    expect(seen).toHaveLength(1)
  })
})

describe('T-37 cache and index lifetime', () => {
  it('t37 one render per (generation, mode, file, text)', async () => {
    const s = await open()
    let mode: 'after' | 'before' = 'after'
    const d = createDescriptions(
      s,
      () => mode,
      () => {},
    )
    const md = d.forFile(undefined)
    const first = md('`Pet` here')
    expect(md('`Pet` here')).toBe(first)
    expect(d.forFile(undefined)('`Pet` here')).toBe(first)
    expect(calls.render).toBe(1)
    md('another text')
    expect(calls.render).toBe(2)
    // another file, or another mode, is another key
    d.forFile('other.yaml')('`Pet` here')
    expect(calls.render).toBe(3)
    mode = 'before'
    d.forFile(undefined)('`Pet` here')
    expect(calls.render).toBe(4)
  })
  it('t37 setLinks renders again', async () => {
    const s = await open()
    const d = createDescriptions(
      s,
      () => 'after',
      () => {},
    )
    d.forFile(undefined)('`Pet` here')
    d.setLinks({ disableSchemaLinks: true } as any)
    d.forFile(undefined)('`Pet` here')
    expect(calls.render).toBe(2)
  })
  it('t37 a new generation renders again', async () => {
    const s = await open()
    const d = createDescriptions(
      s,
      () => 'after',
      () => {},
    )
    d.forFile(undefined)('`Pet` here')
    await s.load(doc(['Pet', 'Dog']))
    d.forFile(undefined)('`Pet` here')
    expect(calls.render).toBe(2)
  })
  it('t37 clear() empties the cache', async () => {
    const s = await open()
    const d = createDescriptions(
      s,
      () => 'after',
      () => {},
    )
    d.forFile(undefined)('x')
    d.clear()
    d.forFile(undefined)('x')
    expect(calls.render).toBe(2)
  })
  it('t37 the index is built lazily: not for plain text, once per generation and mode for the rest', async () => {
    const s = await open()
    const d = createDescriptions(
      s,
      () => 'after',
      () => {},
    )
    const md = d.forFile(undefined)
    md('plain words only, even Pet and BLR-11')
    md('**bold** and [a link](https://example.com)')
    expect(calls.index).toBe(0)
    md('see `Pet`')
    expect(calls.index).toBe(1)
    md('see `Pet` again, and `Dog`')
    md('[r](#/components/schemas/Pet)')
    expect(calls.index).toBe(1)
    await s.load(doc(['Pet']))
    md('see `Pet`')
    expect(calls.index).toBe(2)
  })
})
