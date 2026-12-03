// graphql is an optional peer dependency: a GraphQL document read where the host did not install it fails with a clear
// message, not a module error
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'

describe('graphql missing', () => {
  afterEach(() => {
    vi.doUnmock('graphql')
    vi.resetModules()
  })

  it('loadGraphql reports a failed import as the missing peer', async () => {
    const { GRAPHQL_MISSING, loadGraphql } = await import('../../../src/worker/convert')
    const err = await loadGraphql(() => Promise.reject(new Error("Cannot find package 'graphql'"))).catch((e: Error) => e)
    expect(err).toBeInstanceOf(Error)
    expect((err as Error).message).toBe(GRAPHQL_MISSING)
    expect(((err as Error).cause as Error).message).toContain("'graphql'")
  })

  it('a GraphQL document fails with the message when graphql cannot be imported', async () => {
    vi.doMock('graphql', () => {
      throw new Error("Cannot find package 'graphql' imported from api-doc-viewer")
    })
    const { toDocument } = await import('../../../src/worker/convert')
    await expect(toDocument({ graphql: 'type Query { a: Int }' })).rejects.toThrow(
      'GraphQL documents with worker: false need the graphql package (^16.11 || ^17) installed',
    )
  })

  it('a GraphQL document converts when graphql is there', async () => {
    const { toDocument } = await import('../../../src/worker/convert')
    expect(await toDocument({ graphql: 'type Query { a: Int }' })).toBeTypeOf('object')
  })
})
