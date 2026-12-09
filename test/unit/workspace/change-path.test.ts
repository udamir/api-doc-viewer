// Where a change is: each change group carries the path api-smart-diff reports (an added, removed and changed field),
// and in a workspace its address in the file that declares it (a shared definition: its home file).
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createSession, type Session } from '../../../src/session/session'

const sessions: Session[] = []
afterEach(() => {
  for (const s of sessions.splice(0)) s.destroy()
})
const ready = async (input: Parameters<Session['load']>[0]) => {
  const s = createSession(input, { worker: false })
  sessions.push(s)
  await s.whenReady()
  return s
}
const doc = (props: Record<string, unknown>) =>
  JSON.stringify({
    openapi: '3.0.3',
    info: { title: 'T', version: '1' },
    paths: {
      '/pets': {
        post: {
          requestBody: { content: { 'application/json': { schema: { type: 'object', properties: props } } } },
          responses: { '200': { description: 'ok' } },
        },
      },
    },
  })

describe('change paths', () => {
  it('a group carries the path of the change: a field added, removed, changed', async () => {
    const s = await ready({
      before: { text: doc({ name: { type: 'string' }, age: { type: 'integer' } }) },
      after: { text: doc({ name: { type: 'number' }, tag: { type: 'string' } }) },
    })
    const id = [...s.outline('diff')!.entries.values()].find((e) => e.pointer === '/paths/~1pets/post')!.id
    const groups = (await s.changes([id])).get(id)!
    const body = '/paths/~1pets/post/requestBody/content/application~1json/schema/properties'
    const paths = groups.map((g) => g.path).sort()
    expect(paths).toEqual([`${body}/age`, `${body}/name/type`, `${body}/tag`].sort())
    // no workspace: no address
    expect(groups.every((g) => g.address === undefined)).toBe(true)
  })

  it('a workspace: a change in a shared definition has its address in the file that declares it', async () => {
    const root = (ref: string) =>
      JSON.stringify({
        openapi: '3.0.3',
        info: { title: 'Pets', version: '1' },
        paths: {
          '/pets': { get: { responses: { '200': { description: 'ok', content: { 'application/json': { schema: { $ref: ref } } } } } } },
        },
      })
    const common = (t: string) => JSON.stringify({ components: { schemas: { Pet: { type: 'object', properties: { tag: { type: t } } } } } })
    const side = (t: string) => ({
      root: '',
      files: [
        { path: 'api.json', text: root('common.json#/components/schemas/Pet'), content: 'api' },
        { path: 'common.json', text: common(t), content: `common-${t}` },
      ],
    })
    const s = await ready({ before: side('string'), after: side('integer') })
    const op = [...s.outline('diff', 'api.json')!.entries.values()].find((e) => e.pointer === '/paths/~1pets/get')!
    const groups = (await s.changes([op.id])).get(op.id)!
    expect(groups.length).toBe(1)
    expect(groups[0]!.address).toBe('common.json#/components/schemas/Pet/properties/tag/type')
  })
})
