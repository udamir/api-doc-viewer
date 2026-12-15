// The demo's history provider (a fake host): each example's history is made of its own versions, the after version as
// the current one and the before version, with dated sample metadata. The Pet store adds v1.5.0, a version between its
// two (Pet gets birthDate, the name's description grows). Every target (an entry, the Overview) gets the same list, so
// every example also has document history. Answers come after `delay` ms. The stories use the same versions.
import type { HistoryContent, HistoryPage, HistoryProvider, HistoryVersion } from '../../../../src'
import type { PortalExample } from '../examples'

/** a version with what `read` returns for it */
export interface DemoVersion extends HistoryVersion {
  content: () => HistoryContent | Promise<HistoryContent>
}

/** the Pet store's metadata (the prototype's, approved with the design) */
const PET_META: Record<string, { date: string; author: string; message: string }> = {
  'v2.0.0': { date: '2026-12-02T10:00:00Z', author: 'Anna Keller', message: 'UUID ids for pets, kind is required on Pet' },
  'v1.5.0': { date: '2026-10-14T10:00:00Z', author: 'Marcus Webb', message: 'Add Pet.birthDate, say more about the name' },
  'v1.4.0': { date: '2026-08-21T10:00:00Z', author: 'Priya Nair', message: 'List pets gets the kind filter, Pet gets tag' },
}

/** older rows of a long history (list only: their contents are v1.4.0's) */
export const OLDER: [label: string, date: string, author: string, message: string][] = [
  ['a91c3e2', '2026-08-02', 'Tomás Rivera', 'Draft: petId as a uuid (not released)'],
  ['v1.3.2', '2026-06-30', 'Lena Fischer', 'Fix the maxLength of Pet.name in the docs'],
  ['v1.3.1', '2026-06-12', 'Ken Ito', 'Error schema: add details'],
  ['v1.3.0', '2026-05-27', 'Priya Nair', 'Owners: contact is a Phone or an Address'],
  ['v1.2.4', '2026-05-09', 'Marcus Webb', 'Clarify the limit parameter of List pets'],
  ['v1.2.3', '2026-04-22', 'Anna Keller', 'Pets: vaccinated defaults to false'],
  ['v1.2.2', '2026-04-03', 'Tomás Rivera', 'Typo in the summary of showPetById'],
  ['v1.2.1', '2026-03-18', 'Lena Fischer', 'Category is a recursive tree'],
  ['v1.2.0', '2026-03-02', 'Ken Ito', 'Add List photos of a pet'],
  ['v1.1.3', '2026-02-16', 'Marcus Webb', 'Document the 200 response of Get an owner'],
  ['v1.1.2', '2026-02-02', 'Priya Nair', 'Owner.email is an email address'],
  ['v1.1.1', '2026-01-19', 'Anna Keller', 'Fix the Kind enum order'],
  ['v1.1.0', '2026-01-08', 'Tomás Rivera', 'Add the owners resource'],
  ['v1.0.2', '2025-12-11', 'Lena Fischer', 'Describe the Error schema'],
  ['v1.0.1', '2025-11-26', 'Ken Ito', 'Pets are tagged'],
  ['v1.0.0', '2025-11-10', 'Anna Keller', 'First release: pets API'],
]

/** v1.5.0 of the Pet store from its v1.4.0 text */
export function petsV150(v140: string): string {
  return v140
    .replace('version: 1.4.0', 'version: 1.5.0')
    .replace("description: The pet's name }", "description: The pet's name, as shown on the collar }")
    .replace(
      '        vaccinated: { type: boolean, default: false }\n    NewPet:',
      '        vaccinated: { type: boolean, default: false }\n        birthDate: { type: string, format: date }\n    NewPet:',
    )
}

const textOf = async (c: PortalExample['after']): Promise<string> => {
  const v = (await c()) as { text?: string }
  return v.text ?? ''
}

/** the Pet store examples (one document or two versions of it) */
const PETS = new Set(['openapi', 'openapi-examples', 'docs-openapi'])

/**
 * The versions of an example, newest first: the current (after) one, v1.5.0 for the Pet store, the before one (marked
 * `before` when the example is shown as a comparison, `compare`, by default when it has two versions). The Pet
 * store's documentation example has the same three. `older` adds the rows of a long history.
 */
export function demoVersions(ex: PortalExample, o: { older?: boolean; compare?: boolean } = {}): DemoVersion[] {
  if (PETS.has(ex.id)) {
    // the documentation example has no before version: the comparison's
    const v140 = async (): Promise<string> => {
      if (ex.before) return textOf(ex.before)
      const { EXAMPLES } = await import('../../examples/examples')
      return textOf(EXAMPLES.find((e) => e.id === 'openapi')!.before!)
    }
    const compare = o.compare ?? !!ex.before
    const out: DemoVersion[] = [
      { id: 'v2.0.0', label: 'v2.0.0', ...PET_META['v2.0.0']!, current: true, content: ex.after },
      {
        id: 'v1.5.0',
        label: 'v1.5.0',
        ...PET_META['v1.5.0']!,
        content: async () => ({ text: petsV150(await v140()), name: 'pets-v1.5.yaml' }),
      },
      {
        id: 'v1.4.0',
        label: 'v1.4.0',
        ...PET_META['v1.4.0']!,
        ...(compare ? { before: true } : {}),
        content: async () => ({ text: await v140(), name: 'pets-v1.yaml' }),
      },
    ]
    if (o.older)
      for (const [label, date, author, message] of OLDER)
        out.push({ id: label, label, date: `${date}T10:00:00Z`, author, message, content: out[2]!.content })
    return out
  }
  const [b, a] = ex.labels ?? ['before', 'after']
  const out: DemoVersion[] = [
    { id: a, label: a, date: '2026-12-02T10:00:00Z', author: 'Anna Keller', message: `Release ${a}`, current: true, content: ex.after },
  ]
  if (ex.before)
    out.push({
      id: b,
      label: b,
      date: '2026-10-14T10:00:00Z',
      author: 'Marcus Webb',
      message: `Release ${b}`,
      before: true,
      content: ex.before,
    })
  return out
}

/** wait `ms` (none: at once), or reject when the request is aborted */
function later(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(signal.reason)
  if (!ms) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(t)
        reject(signal.reason)
      },
      { once: true },
    )
  })
}

/** a provider over a list of versions (paged by `pageSize`), answering after `delay` ms */
export function versionsProvider(versions: () => DemoVersion[], o: { delay?: number; pageSize?: number } = {}): HistoryProvider {
  const strip = ({ content: _c, ...v }: DemoVersion): HistoryVersion => v
  return {
    ...(o.pageSize ? { pageSize: o.pageSize } : {}),
    async list(ctx): Promise<HistoryPage | null> {
      await later(o.delay ?? 0, ctx.signal)
      const all = versions()
      const from = ctx.cursor ? Number(ctx.cursor) : 0
      const to = from + ctx.limit
      return { versions: all.slice(from, to).map(strip), ...(to < all.length ? { next: String(to) } : {}) }
    },
    async read(ctx): Promise<HistoryContent> {
      await later(o.delay ?? 0, ctx.signal)
      const v = versions().find((x) => x.id === ctx.version)
      if (!v) throw new Error(`no version ${ctx.version}`)
      return v.content()
    },
  }
}

/** the demo's provider: the history of the example shown now (`current()`), after `delay` ms */
export function demoHistory(current: () => PortalExample | undefined, delay = 300): HistoryProvider {
  let of: PortalExample | undefined
  let cached: DemoVersion[] = []
  return versionsProvider(
    () => {
      const ex = current()
      if (ex !== of) cached = ex ? demoVersions((of = ex)) : []
      return cached
    },
    { delay },
  )
}
