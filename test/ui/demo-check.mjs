// T-26 (api-viewer-next#008, R-09, D-30): the portal's demo on a phone. The built portal's /demo (pnpm docs:build) opened in
// Chrome with a touch context at 360 x 780 and 390 x 844, in each layout (?layout=sidebar|stacked|embedded). Per case:
//   - no document overflow (scrollWidth <= the viewport's width, both the page and the body)
//   - the demo bar is one row: the controls shown with More closed sit on one line (the bar is at most 56 px high), and its
//     More disclosure (`.dtb-more`, a <details> whose <summary> is the button) is there
//   - More opens (`.dtb-more[open]`), shows the layout buttons (`[data-layout]`), a layout picked there switches the viewer
//     (`.dtb-on` follows, a stacked viewer draws `.av-stk`, the others do not) and every target in it is 44 px or more
//   - the viewer is reachable and loaded: `#status` reads "loaded in", the viewer is at least 240 px high and its bottom and
//     the status bar's are inside the first screen (the height is `dvh` minus the bars)
//   - the status bar is one line (`.dsb` at most 40 px high, its texts not wrapped)
//   - "Your files" (without only=): the Before / After file buttons on a second bar row, 44 px, inside the screen
// Hooks it relies on in the demo (docs/.vitepress/theme/demo/): `.dtb` the bar, `.dtb-more` the More disclosure (its
// <summary> the button), `.dtb-layout [data-layout]` the layout buttons (inside More on a phone), `#viewer`, `.dsb` the status
// bar, `#status`.
//
// usage: node test/ui/demo-check.mjs [dir=docs/.vitepress/dist] [only=<layout>]; BASE=<url of a running demo> checks that one
// Exit code 1 when a case fails. Playwright: playwright-core, Chrome (channel 'chrome').
import { demoPage } from '../perf/demo-page.mjs'

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright-core')
const arg = Object.fromEntries(process.argv.slice(2).map((a) => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]))
const PHONES = [
  { name: '360x780', width: 360, height: 780 },
  { name: '390x844', width: 390, height: 844 },
]
const LAYOUTS = ['sidebar', 'stacked', 'embedded'].filter((l) => !arg.only || arg.only === l)

const demo = await demoPage({ url: process.env.BASE, dir: arg.dir })
const browser = await chromium.launch({ channel: 'chrome' })
let failed = 0
const fail = (label, msg) => {
  failed++
  console.log(`  ✗ ${label}: ${msg}`)
}

for (const phone of PHONES) {
  for (const layout of LAYOUTS) {
    const label = `${phone.name} ${layout}`
    const context = await browser.newContext({
      viewport: { width: phone.width, height: phone.height },
      hasTouch: true,
      reducedMotion: 'reduce',
    })
    const page = await context.newPage()
    const before = failed
    try {
      await page.goto(`${demo.url}?layout=${layout}#example=openapi`)
      await page.waitForFunction(() => /loaded in/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 60000 })
      if (!(await page.evaluate(() => matchMedia('(pointer: coarse)').matches))) fail(label, 'pointer not coarse')

      // no document overflow
      const over = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth - innerWidth,
        body: document.body.scrollWidth - innerWidth,
      }))
      if (over.page > 0 || over.body > 0) fail(label, `document overflow: page ${over.page}px, body ${over.body}px`)

      // the bar is one row, with a More disclosure
      const bar = await page.evaluate(() => {
        const dtb = document.querySelector('.dtb')
        if (!dtb) return { missing: true }
        const r = dtb.getBoundingClientRect()
        const inOpenPopup = (e) => !!e.closest('details[open] > :not(summary)')
        const shown = (e) => {
          const b = e.getBoundingClientRect()
          return b.width > 0 && b.height > 0 && getComputedStyle(e).visibility !== 'hidden'
        }
        const controls = [...dtb.querySelectorAll('button, select, summary, label, input')].filter((e) => shown(e) && !inOpenPopup(e))
        const rows = new Set(controls.map((e) => Math.round(e.getBoundingClientRect().top / 8)))
        return {
          height: Math.round(r.height),
          more: !!dtb.querySelector('.dtb-more > summary') && shown(dtb.querySelector('.dtb-more > summary')),
          rows: rows.size,
          outside: controls
            .filter((e) => {
              const b = e.getBoundingClientRect()
              return b.top < r.top - 1 || b.bottom > r.bottom + 1 || b.right > innerWidth + 1
            })
            .map((e) => e.className || e.tagName)
            .slice(0, 5),
          layoutShownClosed: [...dtb.querySelectorAll('[data-layout]')].some((e) => shown(e) && !inOpenPopup(e)),
        }
      })
      if (bar.missing) fail(label, 'no .dtb bar')
      else {
        if (bar.height > 56) fail(label, `the bar is ${bar.height}px high (one row: at most 56)`)
        if (bar.rows > 1) fail(label, `the bar's controls are on ${bar.rows} rows`)
        if (!bar.more) fail(label, 'no visible More disclosure (.dtb-more > summary)')
        if (bar.outside.length) fail(label, `controls outside the bar or the screen: ${bar.outside.join(', ')}`)
        if (bar.layoutShownClosed) fail(label, 'the layout buttons are on the bar, not in More')
      }

      // More opens and switches the layout
      const more = page.locator('.dtb-more > summary')
      if (await more.count()) {
        await more.first().tap()
        const open = await page.evaluate(() => !!document.querySelector('.dtb-more[open]'))
        if (!open) fail(label, 'More did not open')
        const target = layout === 'stacked' ? 'embedded' : 'stacked'
        const btn = page.locator(`.dtb-more [data-layout="${target}"]`)
        if (!(await btn.count()) || !(await btn.first().isVisible())) fail(label, `no visible [data-layout="${target}"] in More`)
        else {
          const small = await page.evaluate(() =>
            [...document.querySelectorAll('.dtb-more[open] button, .dtb-more[open] select')]
              .filter((e) => e.getBoundingClientRect().width > 0)
              .filter((e) => {
                const b = e.getBoundingClientRect()
                return b.height < 44 || b.width < 44
              })
              .map(
                (e) =>
                  `${e.className || e.tagName}:${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`,
              ),
          )
          if (small.length) fail(label, `targets under 44 px in More: ${small.slice(0, 6).join(', ')}`)
          await btn.first().tap()
          await page
            .waitForFunction((t) => document.querySelector(`.dtb [data-layout="${t}"]`)?.classList.contains('dtb-on'), target, {
              timeout: 10000,
            })
            .catch(() => fail(label, `More's ${target} did not become the layout (.dtb-on)`))
          await page.waitForTimeout(500)
          const stk = await page.evaluate(() => !!document.querySelector('.av-stk'))
          if (stk !== (target === 'stacked')) fail(label, `after ${target}: .av-stk ${stk ? 'drawn' : 'absent'}`)
          const over2 = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
          if (over2 > 0) fail(label, `after ${target}: document overflow ${over2}px`)
        }
      }

      // the viewer is reachable and loaded, inside the first screen
      const view = await page.evaluate(() => {
        const v = document.querySelector('#viewer')
        const s = document.querySelector('.dsb')
        const vb = v?.getBoundingClientRect()
        return {
          viewerHeight: Math.round(vb?.height ?? 0),
          viewerBottom: Math.round(vb?.bottom ?? 0),
          statusBottom: Math.round(s?.getBoundingClientRect().bottom ?? 0),
          loaded: /loaded in/.test(document.querySelector('#status')?.textContent ?? ''),
          root: !!v?.querySelector('.av-root, .lb-root'),
          vh: innerHeight,
        }
      })
      if (!view.loaded) fail(label, '#status does not read "loaded in"')
      if (!view.root) fail(label, 'no viewer root in #viewer')
      if (view.viewerHeight < 240) fail(label, `the viewer is ${view.viewerHeight}px high`)
      if (view.viewerBottom > view.vh + 1 || view.statusBottom > view.vh + 1)
        fail(label, `viewer bottom ${view.viewerBottom}, status bottom ${view.statusBottom} below the first screen (${view.vh})`)

      // the status bar is one line
      const status = await page.evaluate(() => {
        const s = document.querySelector('.dsb')
        if (!s) return { missing: true }
        const lh = parseFloat(getComputedStyle(s).lineHeight) || parseFloat(getComputedStyle(s).fontSize) * 1.4
        const kids = [...s.children].filter((e) => e.getBoundingClientRect().width > 0)
        return {
          height: Math.round(s.getBoundingClientRect().height),
          lines: Math.max(0, ...kids.map((e) => Math.round(e.getBoundingClientRect().height / lh))),
          rows: new Set(kids.map((e) => Math.round(e.getBoundingClientRect().top / 8))).size,
          right: Math.max(0, ...kids.map((e) => Math.round(e.getBoundingClientRect().right))) - innerWidth,
        }
      })
      if (status.missing) fail(label, 'no .dsb status bar')
      else if (status.height > 40 || status.lines > 1 || status.rows > 1 || status.right > 0)
        fail(label, `the status bar is not one line (${JSON.stringify(status)})`)
    } catch (e) {
      fail(label, String(e.message ?? e).split('\n')[0])
    }
    console.log(`${failed === before ? '✓' : '✗'} ${label}`)
    await context.close()
  }
}
// "Your files" on a phone: the picker's last option shows the Before / After file buttons on a second row of the bar (the
// only case where it is two rows), each a 44 px target inside the screen, with no document overflow
let extra = 0
if (!arg.only) {
  for (const phone of PHONES) {
    const label = `${phone.name} your files`
    extra++
    const context = await browser.newContext({
      viewport: { width: phone.width, height: phone.height },
      hasTouch: true,
      reducedMotion: 'reduce',
    })
    const page = await context.newPage()
    const before = failed
    try {
      await page.goto(`${demo.url}#example=openapi`)
      await page.waitForFunction(() => /loaded in/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 60000 })
      await page.selectOption('#example', 'custom')
      await page.waitForTimeout(300)
      const r = await page.evaluate(() => {
        const bar = document.querySelector('.dtb').getBoundingClientRect()
        const files = [...document.querySelectorAll('.dtb-file')].map((e) => e.getBoundingClientRect())
        const pick = document.querySelector('#example').getBoundingClientRect()
        return {
          bar: Math.round(bar.height),
          files: files.map((b) => ({
            w: Math.round(b.width),
            h: Math.round(b.height),
            top: Math.round(b.top),
            right: Math.round(b.right),
          })),
          pickBottom: Math.round(pick.bottom),
          over: document.documentElement.scrollWidth - innerWidth,
          vw: innerWidth,
        }
      })
      if (r.files.length !== 2) fail(label, `${r.files.length} file buttons`)
      else {
        if (r.files.some((f) => f.h < 44 || f.w < 44)) fail(label, `file buttons under 44 px: ${JSON.stringify(r.files)}`)
        if (r.files.some((f) => f.top < r.pickBottom)) fail(label, 'the file buttons are not on a row under the picker')
        if (r.files[0].top !== r.files[1].top) fail(label, 'the file buttons are not on one row')
        if (r.files.some((f) => f.right > r.vw)) fail(label, 'a file button is outside the screen')
      }
      if (r.bar > 112) fail(label, `the bar is ${r.bar}px high (two rows: at most 112)`)
      if (r.over > 0) fail(label, `document overflow ${r.over}px`)
    } catch (e) {
      fail(label, String(e.message ?? e).split('\n')[0])
    }
    console.log(`${failed === before ? '✓' : '✗'} ${label}`)
    await context.close()
  }
}
await browser.close()
demo.close()
console.log(`\n${PHONES.length * LAYOUTS.length + extra} cases, ${failed} failures`)
process.exitCode = failed ? 1 : 0
