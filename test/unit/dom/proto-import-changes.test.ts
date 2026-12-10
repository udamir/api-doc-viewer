// A Protobuf set compared where only an imported file changed: the rpc of the service file steps through those changes
// (previous / next counts them), its oneof member that reaches them carries their count; picking another member, which
// has none, keeps the count (previous / next steps through the change list and picks the member back to show one).
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { createViewer } from '../../../src/dom/viewer'
import { createSession, type Session } from '../../../src/session/session'
import { host } from '../../helpers/geometry'
import { importSet, RPC } from '../../helpers/proto-imports'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const f of cleanups.splice(0).reverse()) f()
  document.body.innerHTML = ''
})
const until = async (ok: () => boolean, ms = 4000) => {
  const t0 = Date.now()
  while (!ok()) {
    if (Date.now() - t0 > ms) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 10))
  }
}

describe('change count markers', () => {
  it('each severity class gives the marker that severity colour', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/lines/lines.css'), 'utf8')
    for (const k of ['b', 'r', 'n', 'd', 'a', 'u']) expect(css).toContain(`.lb-sev-${k}{--s:var(--sev-${k})}`)
  })
})

describe('changes of an imported file in a file set', () => {
  it('are stops of the rpc that reaches them through a oneof member, which is marked and picked', async () => {
    const s: Session = createSession(undefined, { worker: false })
    cleanups.push(() => s.destroy())
    await s.load({ before: importSet(false), after: importSet(true) })
    const el = host()
    el.style.height = '1600px'
    const v = createViewer(el, { session: s, routing: 'none' })
    cleanups.push(() => v.destroy())
    await until(() => !!el.querySelector('.av-outline .av-o-entry'))
    v.navigate({ entry: `proto/svc.proto:${RPC}`, mode: 'diff' })
    const pos = () => el.querySelector('.av-entry-head .av-cb-pos')?.textContent ?? ''
    await until(() => /\/ [1-9]/.test(pos()))
    // every change of the list (5 through metrics_event, 1 through metrics_done, 2 through error)
    expect(pos()).toBe('– / 8')
    const tab = (label: string) => [...el.querySelectorAll<HTMLElement>('.lb-swi')].find((x) => x.title === label)!
    // the member with the changes: picked, with a change marker; the others: none
    expect(tab('metrics_event · #5').getAttribute('aria-selected')).toBe('true')
    // its marker in the colour of the most severe change it counts (3 non-breaking, 2 annotation)
    const mk = tab('metrics_event · #5').querySelector('.lb-mk')!
    expect(mk.textContent).toBe('● 5')
    expect(mk.className).toContain('lb-sev-n')
    // the later members with changes: each in its own most severe type (a type changed: breaking)
    expect(tab('metrics_done · #6').querySelector('.lb-mk')!.className).toContain('lb-sev-b')
    expect(tab('error · #7').querySelector('.lb-mk')!.className).toContain('lb-sev-n')
    // the members' list: Changed first, then No changes
    const groups = [...el.querySelectorAll('.lb-swpop')][0]!
    const order = [...groups.children].map((x) =>
      x.classList.contains('lb-swg') ? `# ${x.textContent}` : x.querySelector('.lb-label')!.textContent,
    )
    expect(order).toEqual([
      '# Changed',
      'metrics_event · #5',
      'metrics_done · #6',
      'error · #7',
      '# No changes',
      'auth · #2',
      'trading_day_closed · #3',
      'metrics · #4',
    ])
    expect(tab('auth · #2').querySelector('.lb-mk')!.className).toContain('lb-sev-u')
    // another member: the list stays, so does the count; the next change picks the member that shows it again
    tab('auth · #2').click()
    await until(() => tab('auth · #2').getAttribute('aria-selected') === 'true')
    expect(pos()).toBe('– / 8')
    v.nextChange(1)
    expect(pos()).toBe('1 / 8')
    await until(() => tab('metrics_event · #5').getAttribute('aria-selected') === 'true')
    // the breaking change is reached through metrics_done: stepping to it picks that member
    for (let k = 2; k <= 6; k++) v.nextChange(1)
    expect(pos()).toBe('6 / 8')
    await until(() => tab('metrics_done · #6').getAttribute('aria-selected') === 'true')
    v.nextChange(-1)
    expect(pos()).toBe('5 / 8')
    await until(() => tab('metrics_event · #5').getAttribute('aria-selected') === 'true')
  })
})
