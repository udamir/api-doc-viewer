// schemaIndex: which names and refs in a description link to an entry (design.md D-03): code spans, explicit ref links
// and qualified names only, never plain words; a short name only inside its own file; ambiguity never links.
import { Window } from 'happy-dom'
import { describe, expect, it } from 'vite-plus/test'
import { renderMarkdown } from '../../../src/core/md-render'
import { type IndexFile, schemaIndex } from '../../../src/core/schema-index'
import type { EntryRef } from '../../../src/core/types'

const dom = (html: string) => {
  const root = new Window().document.createElement('div')
  root.innerHTML = html
  return root
}
const ent = (file: string | undefined, kind: string, title: string, o: { subtitle?: string; pointer?: string } = {}): EntryRef =>
  ({
    id: file ? `${file}:${kind} ${title}` : `${kind} ${title}`,
    kind,
    title,
    subtitle: o.subtitle,
    pointer: o.pointer ?? `/components/schemas/${title}`,
    file,
  }) as EntryRef
/** a description of `file` rendered with the index's resolver */
const render = (md: string, files: IndexFile[] | undefined, entries: EntryRef[], file?: string) => {
  const idx = schemaIndex(files, entries)
  return renderMarkdown(md, { resolve: (t, from) => idx.resolve(t, from, file) })
}
const links = (html: string) => [...dom(html).querySelectorAll('a.lb-sl')]

describe('T-13 short names in one document', () => {
  const entries = [ent(undefined, 'schema', 'Pet'), ent(undefined, 'schema', 'PetStatus')]
  it('t13 an exact, case-sensitive name in a code span links; everything else stays plain', () => {
    const html = render('`Pet` `pet` `Pe` `Unknown` `` Pet `` `Pet ` and Pet', undefined, entries)
    const a = links(html)
    expect(a.map((x) => x.textContent)).toEqual(['Pet', 'Pet'])
    for (const x of a) {
      expect(x.getAttribute('data-entry')).toBe('schema Pet')
      expect(x.getAttribute('href')).toBe('#')
      expect(x.querySelector('code')).not.toBeNull()
    }
    // `pet`, `Pe`, `Unknown`, `Pet ` stay code; the plain word is plain text
    expect(dom(html).querySelectorAll('code')).toHaveLength(6)
    expect(dom(html).querySelectorAll('a')).toHaveLength(2)
    expect(html.endsWith('and Pet</p>')).toBe(true)
  })
  it('t13 the index itself takes the text exactly', () => {
    const idx = schemaIndex(undefined, entries)
    expect(idx.resolve('Pet', 'code', undefined)).toMatchObject({ entry: 'schema Pet', title: 'Pet' })
    expect(idx.resolve('Pet', 'code', undefined)!.file).toBeUndefined()
    expect(idx.resolve('Pet ', 'code', undefined)).toBeUndefined()
    expect(idx.resolve('pet', 'code', undefined)).toBeUndefined()
    expect(idx.resolve('PetStatus', 'code', undefined)).toMatchObject({ entry: 'schema PetStatus' })
  })
})

describe('T-14 refs', () => {
  const files: IndexFile[] = [
    { id: 'specs/pets.yaml', path: 'specs/pets.yaml', title: 'pets.yaml' },
    { id: 'specs/orders.yaml', path: 'specs/orders.yaml', title: 'orders.yaml' },
  ]
  const entries = [
    ent('specs/pets.yaml', 'schema', 'Pet'),
    ent('specs/pets.yaml', 'schema', 'Pét'),
    ent('specs/orders.yaml', 'schema', 'Order'),
  ]
  const md = [
    '`#/components/schemas/Pet`',
    '[x](#/components/schemas/Pet)',
    '[o](orders.yaml#/components/schemas/Order)',
    '[e](#/components/schemas/P%C3%A9t)',
    '[n](#/components/schemas/Nope)',
  ].join('\n\n')
  const html = render(md, files, entries, 'specs/pets.yaml')

  it('t14 the first four resolve to their entries; the encoded pointer is decoded; a file part is resolved against the path', () => {
    expect(links(html).map((a) => a.getAttribute('data-entry'))).toEqual([
      'specs/pets.yaml:schema Pet',
      'specs/pets.yaml:schema Pet',
      'specs/orders.yaml:schema Order',
      'specs/pets.yaml:schema Pét',
    ])
  })
  it('t14 a ref to nothing stays as written, with no data-entry', () => {
    const n = [...dom(html).querySelectorAll('a')].find((a) => a.textContent === 'n')!
    expect(n.getAttribute('href')).toBe('#/components/schemas/Nope')
    expect(n.hasAttribute('data-entry')).toBe(false)
    expect(n.classList.contains('lb-sl')).toBe(false)
  })
  it('t14 a ref into another file carries that file; one in the same file does not', () => {
    const idx = schemaIndex(files, entries)
    expect(idx.resolve('orders.yaml#/components/schemas/Order', 'href', 'specs/pets.yaml')).toMatchObject({
      entry: 'specs/orders.yaml:schema Order',
      file: 'specs/orders.yaml',
      fileTitle: 'orders.yaml',
    })
    expect(idx.resolve('#/components/schemas/Pet', 'href', 'specs/pets.yaml')!.file).toBeUndefined()
  })
})

describe('T-15 qualified names across files', () => {
  const files: IndexFile[] = [
    { id: 'specs/pets.yaml', path: 'specs/pets.yaml', title: 'pets.yaml' },
    { id: 'proto/orders.proto', path: 'proto/orders.proto', title: 'orders.proto' },
    { id: 'specs/common.yaml', path: 'specs/common.yaml', title: 'common.yaml' },
  ]
  const entries = [
    ent('specs/pets.yaml', 'schema', 'Pet'),
    ent('proto/orders.proto', 'message', 'Order', { subtitle: 'shop.v1.Order', pointer: '/messages/Order' }),
    ent('specs/common.yaml', 'schema', 'Pet'),
  ]
  const idx = schemaIndex(files, entries)
  const from = 'specs/pets.yaml'

  it.each(['shop.v1.Order', '.shop.v1.Order'])('t15 the Protobuf full name %j resolves to its message, with its file', (name) => {
    expect(idx.resolve(name, 'code', from)).toMatchObject({
      entry: 'proto/orders.proto:message Order',
      title: 'Order',
      file: 'proto/orders.proto',
      fileTitle: 'orders.proto',
    })
  })
  it('t15 a hoisted prefix names the definition of its own file, not the same-named one here', () => {
    expect(idx.resolve('common.Pet', 'code', from)).toMatchObject({ entry: 'specs/common.yaml:schema Pet', file: 'specs/common.yaml' })
  })
  it('t15 a link whose href is a qualified name', () => {
    const html = renderMarkdown('[Order](shop.v1.Order)', { resolve: (t, f) => idx.resolve(t, f, from) })
    const [a] = links(html)
    expect(a!.getAttribute('data-entry')).toBe('proto/orders.proto:message Order')
    expect(a!.getAttribute('title')).toBe('Open Order in orders.proto')
  })
  it('t15 the short name Pet resolves in its own file', () => {
    expect(idx.resolve('Pet', 'code', 'specs/common.yaml')).toMatchObject({ entry: 'specs/common.yaml:schema Pet' })
    expect(idx.resolve('Pet', 'code', 'specs/common.yaml')!.file).toBeUndefined()
  })
})

describe('T-16 ambiguity never links wrongly', () => {
  const files: IndexFile[] = [
    { id: 'a.yaml', path: 'a.yaml' },
    { id: 'b.yaml', path: 'b.yaml' },
    { id: 'c.yaml', path: 'c.yaml' },
    { id: 'orders.proto', path: 'orders.proto' },
    { id: 'pets.yaml', path: 'pets.yaml' },
    { id: 'events.yaml', path: 'events.yaml' },
  ]
  const entries = [
    ent('a.yaml', 'schema', 'Item'),
    ent('b.yaml', 'schema', 'Item'),
    ent('orders.proto', 'message', 'OrderItem', { subtitle: 'shop.v1.OrderItem', pointer: '/messages/OrderItem' }),
    ent('events.yaml', 'message', 'Signup', { pointer: '/components/messages/Signup' }),
    ent('events.yaml', 'schema', 'Signup'),
  ]
  const idx = schemaIndex(files, entries)

  it('t16 a short name links in its own file even when another file has the same name', () => {
    expect(idx.resolve('Item', 'code', 'a.yaml')).toMatchObject({ entry: 'a.yaml:schema Item' })
    expect(idx.resolve('Item', 'code', 'b.yaml')).toMatchObject({ entry: 'b.yaml:schema Item' })
  })
  it('t16 a short name of another file never links (only the qualified form does)', () => {
    expect(idx.resolve('Item', 'code', 'c.yaml')).toBeUndefined()
    expect(idx.resolve('OrderItem', 'code', 'pets.yaml')).toBeUndefined()
  })
  it('t16 two entries of one file with the same title: no link', () => {
    expect(idx.resolve('Signup', 'code', 'events.yaml')).toBeUndefined()
  })
  it('t16 in rendered output these stay plain code', () => {
    const html = renderMarkdown('`Item` `OrderItem` `Signup`', {
      resolve: (t, f) => idx.resolve(t, f, 'c.yaml'),
    })
    expect(dom(html).querySelectorAll('a')).toHaveLength(0)
    expect(dom(html).querySelectorAll('code')).toHaveLength(3)
  })
})

// Phase-3 review decisions
describe('F2 a bare relative href is an ordinary link', () => {
  const files: IndexFile[] = [
    { id: 'specs/pets.yaml', path: 'specs/pets.yaml', title: 'pets.yaml' },
    { id: 'proto/orders.proto', path: 'proto/orders.proto', title: 'orders.proto' },
  ]
  const entries = [
    ent('specs/pets.yaml', 'schema', 'Order'),
    ent('specs/pets.yaml', 'schema', 'Pet'),
    ent('proto/orders.proto', 'message', 'Order', { subtitle: 'shop.v1.Order', pointer: '/messages/Order' }),
  ]
  const idx = schemaIndex(files, entries)

  it('f2 a short name as an href is not resolved, though the same name in a code span is', () => {
    expect(idx.resolve('Order', 'href', 'specs/pets.yaml')).toBeUndefined()
    expect(idx.resolve('Pet', 'href', 'specs/pets.yaml')).toBeUndefined()
    expect(idx.resolve('Pet', 'code', 'specs/pets.yaml')).toMatchObject({ entry: 'specs/pets.yaml:schema Pet' })
  })
  it('f2 [x](Order) renders as an ordinary link to the relative path', () => {
    const html = renderMarkdown('[x](Order) and [y](Pet)', { resolve: (t, f) => idx.resolve(t, f, 'specs/pets.yaml') })
    const a = [...dom(html).querySelectorAll('a')]
    expect(a).toHaveLength(2)
    expect(a.map((x) => x.getAttribute('href'))).toEqual(['Order', 'Pet'])
    for (const x of a) {
      expect(x.hasAttribute('data-entry')).toBe(false)
      expect(x.classList.contains('lb-sl')).toBe(false)
    }
  })
  it('f2 ref-like and qualified hrefs still resolve', () => {
    expect(idx.resolve('#/components/schemas/Pet', 'href', 'specs/pets.yaml')).toMatchObject({ entry: 'specs/pets.yaml:schema Pet' })
    expect(idx.resolve('shop.v1.Order', 'href', 'specs/pets.yaml')).toMatchObject({ entry: 'proto/orders.proto:message Order' })
  })
})

describe('F3 a ref whose file part matches two files by title gives no link', () => {
  const files: IndexFile[] = [
    { id: 'specs/pets.yaml', path: 'specs/pets.yaml', title: 'pets.yaml' },
    { id: 'a/shared', path: 'a/shared.yaml', title: 'common.yaml' },
    { id: 'b/shared', path: 'b/shared.yaml', title: 'common.yaml' },
    { id: 'c/only', path: 'c/only.yaml', title: 'only.yaml' },
  ]
  const entries = [
    ent('specs/pets.yaml', 'schema', 'Pet'),
    ent('a/shared', 'schema', 'Pet'),
    ent('b/shared', 'schema', 'Pet'),
    ent('c/only', 'schema', 'Thing'),
  ]
  const idx = schemaIndex(files, entries)
  it('f3 two files with the title: no link', () => {
    expect(idx.resolve('common.yaml#/components/schemas/Pet', 'href', 'specs/pets.yaml')).toBeUndefined()
  })
  it('f3 a title that names one file still links, and an id or a path always wins', () => {
    expect(idx.resolve('only.yaml#/components/schemas/Thing', 'href', 'specs/pets.yaml')).toMatchObject({ entry: 'c/only:schema Thing' })
    expect(idx.resolve('a/shared#/components/schemas/Pet', 'href', 'specs/pets.yaml')).toMatchObject({ entry: 'a/shared:schema Pet' })
    expect(idx.resolve('b/shared.yaml#/components/schemas/Pet', 'href', 'specs/pets.yaml')).toMatchObject({ entry: 'b/shared:schema Pet' })
  })
})
