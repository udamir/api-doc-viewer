// Generated examples: a body gets one made from its schema only when the document gives it none, in any of its media
// types (a response with an example in application/json and none in application/xml has no generated one beside it).
import { describe, expect, it } from 'vite-plus/test'
import { createHandler, type Handler } from '../../../src/worker/handle'
import type { Request, Response } from '../../../src/worker/protocol'
import type { ExampleItem } from '../../../src/lines/examples'

let seq = 5000
type Body = Request extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never
const req = (h: Handler, r: Body, emit?: (m: Response) => void) => h.handle({ ...r, id: ++seq } as Request, emit)

const schema = `{ type: object, properties: { id: { type: string }, n: { type: integer } } }`
const doc = (content: string) => `openapi: 3.1.0
info: { title: t, version: '1' }
paths:
  /things:
    post:
      requestBody:
        content:
${content}
      responses:
        "200":
          description: OK
          content:
${content}
`

async function examples(content: string): Promise<ExampleItem[]> {
  const h = createHandler()
  const res = await req(h, { type: 'load', input: { text: doc(content), name: 'openapi.yaml' } })
  if (res.type === 'error') throw new Error(res.message)
  const r = await req(h, { type: 'examples', doc: 'after', entry: 'POST /things', opened: [] })
  if (r.type !== 'examples') throw new Error(r.type === 'error' ? r.message : r.type)
  return r.items
}

describe('generated examples', () => {
  it('a body with an example in one media type: that example only, none generated for the other', async () => {
    const items = await examples(`            application/json:
              schema: ${schema}
              example: { id: a1, n: 2 }
            application/xml:
              schema: ${schema}`)
    expect(items.filter((x) => x.generated)).toEqual([])
    // the request body's and the response's example, each the document's
    expect(items.map((x) => x.parts[0]!.value)).toEqual(['{"id":"a1","n":2}', '{"id":"a1","n":2}'])
  })

  it('named examples count as the document’s example too', async () => {
    const items = await examples(`            application/xml:
              schema: ${schema}
            application/json:
              schema: ${schema}
              examples: { one: { value: { id: b2 } } }`)
    expect(items.some((x) => x.generated)).toBe(false)
  })

  it('a body without any example of the document: one generated per media type', async () => {
    const items = await examples(`            application/json:
              schema: ${schema}
            application/xml:
              schema: ${schema}`)
    expect(items.length).toBe(4)
    expect(items.every((x) => x.generated)).toBe(true)
  })

  it('one media type with its example: no generated one', async () => {
    const items = await examples(`            application/json:
              schema: ${schema}
              example: { id: c3 }`)
    expect(items.map((x) => x.generated)).toEqual([false, false])
  })
})
