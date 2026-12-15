// Task 007, phase 4: the Links tab follows the loaded version in history mode (T-38, D-21). Document:
// test/unit/fixtures/history/pets-{1,3}.yaml (v1: `GET /pets` uses `Pet`; v3: `Pet` has `owner`, a new `Owner`).
//
// Assumptions: the design names `GET /pets/{petId}`, which the fixtures do not have; `GET /pets` is used. Rows are
// `a.av-lk-i` with the title in `.av-lk-t`; an added link in a comparison is `li.av-lk-add` (`.av-lk-tag` "added").
// This follows from the session-fed Links part and may already pass before Phase 4: it is a regression guard.
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { fakeHistory } from '../../helpers/history-provider'
import { api, histOf, host, page, reset, tabNamed, text, until, viewerOn } from '../../helpers/history-viewer'

afterEach(reset)

const linkRows = (el: ParentNode) => [...el.querySelectorAll<HTMLElement>('[role="tabpanel"] a.av-lk-i')]
const titles = (el: ParentNode) => linkRows(el).map((r) => text(r.querySelector('.av-lk-t')))

describe('T-38 the Links tab in history mode (D-21)', () => {
  it('T-38 View v1 lists v1’s uses; Diff v1 to v3 marks Owner added', async () => {
    const h = fakeHistory()
    const s = await page()
    const el = host()
    const v = viewerOn(el, { session: s, history: h.provider, showLinks: true })
    await v.ready
    v.navigate({ entry: 'GET /pets' })
    await until(() => !!tabNamed(el, 'Links'))
    tabNamed(el, 'Links')!.click()
    await until(() => titles(el).includes('Owner'))
    expect(titles(el)).toContain('Pet')

    await api(v).openHistory({ version: 'v1' })
    await until(() => histOf(v)?.status === 'ready')
    await until(() => titles(el).length > 0 && !titles(el).includes('Owner'))
    expect(titles(el)).toContain('Pet')
    expect(titles(el)).not.toContain('Owner')

    await api(v).openHistory({ from: 'v1' })
    await until(() => histOf(v)?.mode === 'diff' && histOf(v)?.status === 'ready')
    await until(() => el.querySelector('li.av-lk-add') !== null)
    const added = [...el.querySelectorAll<HTMLElement>('li.av-lk-add')].map((li) => text(li.querySelector('.av-lk-t')))
    expect(added).toContain('Owner')
    expect(text(el.querySelector('li.av-lk-add .av-lk-tag'))).toBe('added')
  })
})
