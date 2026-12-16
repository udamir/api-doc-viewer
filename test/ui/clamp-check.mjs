// Show more only where a description is cut, in the installed Chrome (test/ui/clamp-page.html, served by Vite): a
// description that fits in its two lines has no Show more (documentation, and a changed one side by side and inline);
// a long one has it, and a click opens it; narrowed, a short one that is cut gets it, widened again it goes.
//
// usage: node test/ui/clamp-check.mjs [--shots <dir>]   (--shots: a screenshot per case, dark, DSF 2)
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const argv = process.argv.slice(2)
const SHOTS = argv.includes('--shots') ? path.resolve(argv[argv.indexOf('--shots') + 1]) : undefined

const server = await createServer({ root: ROOT, configFile: false, logLevel: 'error', server: { port: 0, host: '127.0.0.1' } })
await server.listen()
const BASE = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch({ channel: 'chrome' })
let failed = 0
const ok = (cond, what) => {
  console.log(`${cond ? '✓' : '✗'} ${what}`)
  if (!cond) failed++
}

/** each clamp drawn: the start of its text, whether its Show more shows, its text's height */
const clamps = (page) =>
  page.$$eval('.lb-clamp:not(.lb-jc)', (cs) =>
    cs.map((c) => {
      const more = c.querySelector(':scope > .lb-more')
      return {
        text: c.firstElementChild.textContent.slice(0, 16),
        more: !!more && getComputedStyle(more).display !== 'none',
        button: c.getAttribute('role') === 'button',
        h: c.firstElementChild.getBoundingClientRect().height,
        // the text taller than its clamp (closed)
        cut: !c.classList.contains('lb-open') && c.firstElementChild.scrollHeight > c.firstElementChild.clientHeight + 1,
      }
    }),
  )

try {
  for (const [name, query] of [
    ['documentation', ''],
    ['side by side', 'diff=1'],
    ['inline', 'diff=1&layout=inline'],
  ]) {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 })
    await page.goto(`${BASE}/test/ui/clamp-page.html?${query}&theme=dark`)
    await page.waitForSelector('body[data-ready]', { timeout: 30000 })
    const cs = await clamps(page)
    const short = cs.filter((c) => c.text.startsWith('SHORT'))
    const long = cs.filter((c) => c.text.startsWith('LONG'))
    if (process.env.DEBUG) console.log(cs)
    ok(
      short.filter((c) => !c.cut).length >= 2 && short.every((c) => c.more === c.cut && c.button === c.cut),
      `${name}: ${short.filter((c) => !c.cut).length} short descriptions in their lines, no Show more (${short.filter((c) => c.cut).length} cut at this width, with it)`,
    )
    ok(long.length > 0 && long.every((c) => c.more && c.button), `${name}: the long description has Show more`)
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `clamp-${name.replace(/ /g, '-')}.png`), fullPage: true })
    // a click on its Show more opens it (only Show more opens and closes a clamp)
    const before = long[0]?.h ?? 0
    await page.locator('.lb-clamp:not(.lb-jc)', { hasText: /^LONG/ }).first().locator('.lb-more').click()
    await page.waitForTimeout(200)
    const after = (await clamps(page)).find((c) => c.text.startsWith('LONG'))
    ok(
      !!after && after.h > before + 20 && after.more,
      `${name}: a click on Show more opens the long one (${before} → ${after?.h} px), Show less`,
    )
    // narrow: the short ones are cut and get Show more; wide again: it goes
    if (name === 'documentation') {
      await page.setViewportSize({ width: 420, height: 1000 })
      await page.waitForTimeout(300)
      const narrow = (await clamps(page)).filter((c) => c.text.startsWith('SHORT'))
      ok(narrow.some((c) => c.more) && narrow.every((c) => c.more === c.cut), 'narrowed: a short description now cut has Show more')
      await page.setViewportSize({ width: 1600, height: 1000 })
      await page.waitForTimeout(300)
      const wide = (await clamps(page)).filter((c) => c.text.startsWith('SHORT'))
      ok(
        wide.every((c) => !c.more),
        'widened again: no Show more',
      )
    }
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}
console.log(failed ? `${failed} failed` : 'all passed')
process.exit(failed ? 1 : 0)
