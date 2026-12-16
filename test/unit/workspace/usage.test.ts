// The Links request across the files of a workspace (src/worker/usage-request.ts, usage-files.ts, session.usage): a
// definition hoisted from another file is listed in its home file, so its users and its reach point at the home entry
// (T-13); Protobuf imports in separate files resolve by fully-qualified name (T-14), every home when the name is
// declared twice (T-15). Entries are entry keys (`file:entry`).
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import type * as Docs from '../../../src/worker/docs'

/** every document session the handlers make, to read the file sessions of a load */
const made = vi.hoisted(() => [] as unknown[])
vi.mock('../../../src/worker/docs', async (orig) => {
  const m = await orig<typeof Docs>()
  return {
    ...m,
    docSession: (...a: Parameters<typeof m.docSession>) => {
      const s = m.docSession(...a)
      made.push(s)
      return s
    },
  }
})

import { multiSet } from '../../../docs/.vitepress/examples/multi-relations'
import type { ApiFile } from '../../../src/core/files'
import { createSession, type Session } from '../../../src/session/session'
import type { HandlerSession } from '../../../src/worker/docs'
import { reachOf, usageOf, usersOf } from '../../../src/worker/usage'
import { homeEntry } from '../../../src/worker/usage-files'
import type { EntryUsage } from '../../../src/session/session'
import type { UsageItem } from '../../../src/worker/protocol'

const SCHEMA = ['uses', 'usedInOperations', 'usedInSchemas']
const links = (r: EntryUsage) => r.sections.map((x) => x.link)
/** an operation's or a schema's `Uses schemas` */
const uses = (r: EntryUsage): UsageItem[] => r.sections.find((x) => x.link === 'uses')?.items ?? []
/** a schema's users: `Used in operations`, then `Used in schemas` */
const used = (r: EntryUsage): UsageItem[] => r.sections.filter((x) => x.link !== 'uses').flatMap((x) => x.items)

const sessions: Session[] = []
const open = () => {
  const s = createSession(undefined, { worker: false })
  sessions.push(s)
  return s
}
afterEach(() => {
  for (const s of sessions.splice(0)) s.destroy()
})

const loadSet = async (id: string) => {
  const s = open()
  await s.load({ files: multiSet(id)!.after() })
  return s
}
/** the file sessions of the latest load, by file id */
const fileSessions = (): Map<string, HandlerSession> => {
  const m = new Map<string, HandlerSession>()
  for (const s of made as HandlerSession[]) if (s.file !== undefined) m.set(s.file, s)
  return m
}
const text = (path: string, t: string): ApiFile => ({ path, source: { text: t, name: path } })

describe('hoisted definitions across files (multi-openapi-shared)', () => {
  it('T-13 a schema of a library file lists the users of the other files by entry key', async () => {
    const s = await loadSet('multi-openapi-shared')
    const r = await s.usage('common:schema Money')
    expect(links(r)).toEqual(SCHEMA)
    const by = Object.fromEntries(used(r).map((i) => [i.entry, i]))
    // events: the AsyncAPI operation uses Money through its channel (a transit target, design D-09)
    expect(Object.keys(by).sort()).toEqual(['billing:GET /invoices/{invoiceId}', 'events:op:onOrderPaid', 'orders:schema Order'])
    expect(by['events:op:onOrderPaid']!.place).toBe('Message orderPaid · Payload · amount')
    expect(by['orders:schema Order']).toMatchObject({ place: 'Order.total' })
    expect(by['billing:GET /invoices/{invoiceId}']!.place).toMatch(/^Response 200/)
    // amount and tax: two places of one user
    expect(by['billing:GET /invoices/{invoiceId}']!.places).toBe(2)
  })

  it('T-13 an operation lists the schemas of other files at their home entry, each once; transit homes never', async () => {
    const s = await loadSet('multi-openapi-shared')
    const billing = await s.usage('billing:GET /invoices/{invoiceId}')
    expect(links(billing)).toEqual(['uses'])
    expect(uses(billing).map((i) => i.entry)).toEqual(expect.arrayContaining(['common:schema Money', 'common:schema Error']))
    expect(uses(billing).filter((i) => i.entry === 'common:schema Money')).toHaveLength(1)
    const orders = await s.usage('orders:GET /orders/{orderId}')
    const ids = uses(orders).map((i) => i.entry)
    // its own file's entry by key, the others' by their home; the 404 of a component response reaches Error
    expect(ids).toEqual(
      expect.arrayContaining(['orders:schema Order', 'common:schema Money', 'common:schema Address', 'common:schema Error']),
    )
    expect(uses(orders).find((i) => i.entry === 'common:schema Error')).toMatchObject({ place: 'Response 404' })
    const list = await s.usage('orders:GET /orders')
    // a component parameter of another file is a transit home: never an item, its schema is not either
    for (const x of [...ids, ...uses(list).map((i) => i.entry)]) expect(x).not.toMatch(/PageLimit|PageToken|NotFound|responses:/)
    // the non-`#` reference (legacy.yaml, no such file) is skipped, with no error
    expect(uses(list).map((i) => i.entry)).toContain('common:schema Pagination')
    expect(ids.join()).not.toMatch(/Legacy/)
  })

  it('R-11 a schema lists the schemas it uses directly across files, at their home entry', async () => {
    const s = await loadSet('multi-openapi-shared')
    const order = await s.usage('orders:schema Order')
    expect(links(order)).toEqual(SCHEMA)
    expect(uses(order)).toEqual(expect.arrayContaining([expect.objectContaining({ entry: 'common:schema Money', place: 'Order.total' })]))
    // direct only: Money's own Currency is not Order's
    expect(uses(order).map((i) => i.entry)).not.toContain('common:schema Currency')
    expect(uses(await s.usage('common:schema Money')).map((i) => i.entry)).toEqual(['common:schema Currency'])
  })

  it('T-13 a hoisted definition resolves to its home entry key (homeEntry); a pointer inside it too', async () => {
    await loadSet('multi-openapi-shared')
    const files = fileSessions()
    const billing = files.get('billing')!
    const money = [...billing.hoisted!].find(([, home]) => home.endsWith('/schemas/Money'))!
    expect(homeEntry(files, 'billing', money[0])).toEqual(['common:schema Money'])
    expect(homeEntry(files, 'billing', `${money[0]}/properties/amount`)).toEqual(['common:schema Money'])
  })

  it('T-13 hoisted units: reachOf lists them (the index has no entry for them), usersOf leaves hoisted users out', async () => {
    const s = await loadSet('multi-openapi-shared')
    const billing = fileSessions().get('billing')!
    const ix = await usageOf(billing, 'after')
    const n = ix.units.entries.length
    const op = ix.units.entries.findIndex((e) => e.id === 'GET /invoices/{invoiceId}')
    expect(op).toBeGreaterThanOrEqual(0)
    const reach = reachOf(ix, op)
    const hoisted = reach.filter((r) => r.unit >= n)
    const nameOf = (u: number) => ix.units.unitName[u]
    expect(hoisted.map((r) => nameOf(r.unit))).toEqual(expect.arrayContaining(['Money', 'Error']))
    // Money reaches Currency: a hoisted unit reached through a hoisted unit, held by it
    const currency = hoisted.find((r) => nameOf(r.unit) === 'Currency')
    expect(currency).toBeDefined()
    expect(nameOf(currency!.holder)).toBe('Money')
    // the users of a hoisted unit: the operation (an entry) is listed; a hoisted user (Money of Currency) is not
    const moneyUnit = hoisted.find((r) => nameOf(r.unit) === 'Money')!.unit
    expect(usersOf(ix, moneyUnit).map((u) => ix.units.entries[u.unit]!.id)).toEqual(['GET /invoices/{invoiceId}'])
    expect(usersOf(ix, currency!.unit)).toEqual([])
    // the session answers for the home entry of each
    const r = await s.usage('billing:GET /invoices/{invoiceId}')
    expect(uses(r).map((i) => i.entry)).toEqual(expect.arrayContaining(['common:schema Money', 'common:schema Currency']))
  })
})

describe('Protobuf imports in separate files', () => {
  it('T-14 a message of a file lists the users of the files that import it, by entry key', async () => {
    const s = await loadSet('multi-proto-separate')
    const r = await s.usage('money:messages:acme.common.v1.Money')
    expect(links(r)).toEqual(SCHEMA)
    expect(
      used(r)
        .map((i) => i.entry)
        .sort(),
    ).toEqual([
      'billing:messages:acme.billing.v1.ChargeRequest',
      'billing:messages:acme.billing.v1.Invoice',
      'orders:messages:acme.orders.v1.Order',
    ])
  })

  it('R-11 a message lists the messages of other files it uses, by entry key', async () => {
    const s = await loadSet('multi-proto-separate')
    const r = await s.usage('orders:messages:acme.orders.v1.Order')
    expect(uses(r).map((i) => i.entry)).toContain('money:messages:acme.common.v1.Money')
    expect(used(r).map((i) => i.entry)).not.toContain('money:messages:acme.common.v1.Money')
  })

  it('T-14 an rpc lists the messages of other files at their home entry', async () => {
    const s = await loadSet('multi-proto-separate')
    const r = await s.usage('billing:rpc:acme.billing.v1.Billing/Charge')
    expect(links(r)).toEqual(['uses'])
    const ids = uses(r).map((i) => i.entry)
    expect(ids).toEqual(expect.arrayContaining(['billing:messages:acme.billing.v1.ChargeRequest', 'money:messages:acme.common.v1.Money']))
    expect(ids.filter((x) => x === 'money:messages:acme.common.v1.Money')).toHaveLength(1)
  })

  it('T-14 a missing import gives no item and no error', async () => {
    const s = open()
    await s.load({
      files: multiSet('multi-proto-separate')!
        .after()
        .filter((f) => !f.path!.includes('money')),
    })
    const charge = await s.usage('billing:rpc:acme.billing.v1.Billing/Charge')
    expect(links(charge)).toEqual(['uses'])
    expect(uses(charge).map((i) => i.entry)).toContain('billing:messages:acme.billing.v1.ChargeRequest')
    expect(
      uses(charge)
        .map((i) => i.entry)
        .join(),
    ).not.toMatch(/Money|money:/)
    const invoice = await s.usage('billing:messages:acme.billing.v1.Invoice')
    expect(links(invoice)).toEqual(SCHEMA)
  })

  it('T-14 imports inside one workspace file (multi-proto-imports) answer for every entry', async () => {
    const s = await loadSet('multi-proto-imports')
    const catalog = await s.usage('proto:rpc:acme.catalog.v1.Catalog/GetProduct')
    expect(links(catalog)).toEqual(['uses'])
    expect(uses(catalog).map((i) => i.entry)).toEqual(expect.arrayContaining(['proto:messages:acme.model.v1.Product']))
    const unit = await s.usage('proto:enums:acme.model.v1.Unit')
    expect(links(unit)).toEqual(SCHEMA)
    expect(used(unit).map((i) => i.entry)).toContain('proto:messages:acme.model.v1.Quantity')
    // a file entry carries no links
    expect((await s.usage('proto:file:catalog.proto')).sections).toEqual([])
  })
})

describe('ambiguous fully-qualified names', () => {
  const money = 'syntax = "proto3";\npackage acme.common.v1;\nmessage Money { int64 units = 1; }\n'
  const charge =
    'syntax = "proto3";\npackage acme.c.v1;\nimport "common/a.proto";\n' +
    'message Charge { acme.common.v1.Money total = 1; }\nservice Svc { rpc Pay(Charge) returns (Charge); }\n'
  const twice = async () => {
    const s = open()
    await s.load({ files: [text('common/a.proto', money), text('common/b.proto', money), text('c.proto', charge)] })
    return s
  }

  it('T-15 the user lists both homes of a name declared in two files', async () => {
    const s = await twice()
    const r = await s.usage('c:rpc:acme.c.v1.Svc/Pay')
    expect(links(r)).toEqual(['uses'])
    const ids = uses(r).map((i) => i.entry)
    expect(ids).toEqual(
      expect.arrayContaining(['c:messages:acme.c.v1.Charge', 'a:messages:acme.common.v1.Money', 'b:messages:acme.common.v1.Money']),
    )
    expect(ids).toHaveLength(3)
  })

  it('T-15 each home lists the user', async () => {
    const s = await twice()
    for (const home of ['a', 'b']) {
      const r = await s.usage(`${home}:messages:acme.common.v1.Money`)
      expect(used(r).map((i) => i.entry)).toEqual(['c:messages:acme.c.v1.Charge'])
    }
  })
})
