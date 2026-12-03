// The pane's column labels: a comparison labels its columns (the versions side by side, "Inline changes" inline);
// documentation has one column and no label row at all.
import { describe, expect, it } from 'vite-plus/test'
import { layout } from '../../../src/lines/layout'
import type { ViewMode } from '../../../src/lines/model'
import { Pane } from '../../../src/lines/render'
import { DEFAULT_STYLE } from '../../../src/lines/style'
import { parseLines } from '../../helpers/dsl'

const lines = parseLines(['=_0 n:id | t:integer', '~b0 n:name | -t:string | +t:integer'].join('\n'))
const pane = (view: ViewMode, labels?: [string, string]) =>
  Pane(layout(lines, view), { view, style: DEFAULT_STYLE, more: new Set() }, labels)

describe('pane column labels', () => {
  it('documentation: no label row', () => {
    const html = pane('docs')
    expect(html).not.toContain('lb-cols')
    expect(html).not.toContain('In the viewer')
  })
  it('inline: one column labelled "Inline changes"', () => {
    expect(pane('inline')).toContain('<div class="lb-cols lb-cols1"><span></span><span>Inline changes</span></div>')
  })
  it('side by side: the two versions', () => {
    expect(pane('side-by-side', ['v1', 'v2'])).toContain('<span>v1</span><span>v2</span>')
  })
})
