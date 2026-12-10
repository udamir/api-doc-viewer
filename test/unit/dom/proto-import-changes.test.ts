// A Protobuf set compared where only an imported file changed: the rpc of the service file steps through those changes
// (previous / next counts them), its oneof member that reaches them carries their count; picking another member, which
// has none, leaves nothing to step through, and picking it back counts them again.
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
    expect(pos()).toBe('– / 5')
    const tab = (label: string) => [...el.querySelectorAll<HTMLElement>('.lb-swi')].find((x) => x.title === label)!
    // the member with the changes: picked, with a change marker; the others: none
    expect(tab('metrics_event · #5').getAttribute('aria-selected')).toBe('true')
    expect(tab('metrics_event · #5').querySelector('.lb-mk')!.className).not.toContain('lb-sev-u')
    expect(tab('auth · #2').querySelector('.lb-mk')!.className).toContain('lb-sev-u')
    // another member: nothing to step through; back: the changes again
    tab('auth · #2').click()
    await until(() => pos() === '– / 0')
    tab('metrics_event · #5').click()
    await until(() => pos() === '– / 5')
  })
})
