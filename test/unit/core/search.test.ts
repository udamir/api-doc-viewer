// The search's matcher (src/core/search.ts): case, accents, whole words, ranges, snippets, markdown as read.
import { describe, expect, it } from 'vite-plus/test'
import { compileQuery, markdownText, SEARCH_FIELDS, snippetOf, tabHas, tabOfField } from '../../../src/core/search'

describe('matcher', () => {
  it('case-insensitive by default, one literal over spaces', () => {
    const m = compileQuery({ text: 'Pet id' })
    expect(m.ranges('the pet ID of a Pet id')).toEqual([
      [4, 10],
      [16, 22],
    ])
    expect(m.count('petid')).toBe(0)
    expect(compileQuery({ text: 'Pet', caseSensitive: true }).count('pet Pet')).toBe(1)
  })
  it('accents folded when the query has none', () => {
    expect(compileQuery({ text: 'cafe' }).ranges('Un café')).toEqual([[3, 7]])
    expect(compileQuery({ text: 'café' }).count('cafe')).toBe(0)
  })
  it('whole words: letters, digits and _ are not boundaries', () => {
    const m = compileQuery({ text: 'pet', wholeWord: true })
    expect(m.count('pet petId my_pet pet.')).toBe(2)
  })
  it('an empty query matches nothing; the default kinds leave out other', () => {
    expect(compileQuery({ text: '  ' }).empty).toBe(true)
    expect([...compileQuery({ text: 'x' }).fields]).toEqual(['name', 'type', 'description', 'value', 'example', 'extension'])
    expect([...compileQuery({ text: 'x', in: ['name'] }).fields]).toEqual(['name'])
  })
  it('ranges on a folded text map back to the original', () => {
    const m = compileQuery({ text: 'pet' })
    expect(m.rangesFolded(m.fold('A PET'), 'A PET')).toEqual([[2, 5]])
  })
})

describe('texts', () => {
  it('markdown read as text: links, emphasis, code, list and heading marks dropped', () => {
    expect(markdownText("# Pets\n\nThe **pet**'s [id](#/x), see `petId`.\n- one\n- two")).toBe("Pets The pet's id, see petId. one two")
  })
  it('a snippet around the first match, its ranges shifted', () => {
    const text = `${'a'.repeat(200)} petId ${'b'.repeat(200)}`
    const r = compileQuery({ text: 'petid' }).ranges(text)
    const s = snippetOf(text, r, 60)
    expect(s.snippet.startsWith('…')).toBe(true)
    expect(s.snippet.slice(s.ranges[0]![0], s.ranges[0]![1])).toBe('petId')
    expect(snippetOf('short petId', [[6, 11]])).toEqual({ snippet: 'short petId', ranges: [[6, 11]] })
  })
})

describe('tabs', () => {
  it('a kind of text is under Schema or Annotation; All lists every kind, Title none', () => {
    expect(SEARCH_FIELDS.map((f) => [f, tabOfField(f)])).toEqual([
      ['name', 'schema'],
      ['type', 'schema'],
      ['description', 'annotation'],
      ['value', 'schema'],
      ['example', 'annotation'],
      ['extension', 'annotation'],
      ['other', 'annotation'],
    ])
    for (const f of SEARCH_FIELDS) {
      expect(tabHas('all', f)).toBe(true)
      expect(tabHas('title', f)).toBe(false)
      expect(tabHas('schema', f)).toBe(tabOfField(f) === 'schema')
      expect(tabHas('annotation', f)).toBe(tabOfField(f) === 'annotation')
    }
  })
})
