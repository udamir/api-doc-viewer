// The README's screenshot of the changes view: the portal's demo page (Pet store comparison, side by side, POST /pets
// open, examples with each section: no examples sidebar), cropped to the viewer and its bars, at device scale 2, light and dark, as WebP into docs/public/screenshots/.
// usage: pnpm docs:build && node docs/.vitepress/screenshot.mjs        (BASE=<demo page URL> for a running portal)
import fs from 'node:fs'
import path from 'node:path'
import { demoPage, ROOT } from '../../test/perf/demo-page.mjs'

const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright-core')
const OUT = path.join(ROOT, 'docs/public/screenshots')
const ENTRY = 'POST /pets'
const demo = await demoPage({ url: process.env.BASE })
const browser = await chromium.launch({ channel: 'chrome' })
fs.mkdirSync(OUT, { recursive: true })
try {
  for (const scheme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1010 }, deviceScaleFactor: 2, colorScheme: scheme })
    await page.goto(`${demo.url}?examples=block#example=openapi`)
    await page.waitForFunction(() => /loaded in/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 60000 })
    await page.evaluate((entry) => window.viewer.navigate({ entry }), ENTRY)
    await page.waitForSelector('.av-lines [role="tree"] > [data-k]')
    await page.mouse.move(0, 0)
    await page.waitForTimeout(800)
    // the toolbar, the viewer and the status bar
    const clip = await page.evaluate(() => {
      const top = document.querySelector('#toolbar').getBoundingClientRect()
      const bottom = document.querySelector('#statusbar').getBoundingClientRect()
      return { x: top.x, y: top.y, width: top.width, height: bottom.bottom - top.y }
    })
    const png = await page.screenshot({ clip })
    // WebP, encoded by the browser
    const webp = await page.evaluate(async (src) => {
      const img = new Image()
      img.src = src
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.naturalWidth
      c.height = img.naturalHeight
      c.getContext('2d').drawImage(img, 0, 0)
      return c.toDataURL('image/webp', 0.9)
    }, `data:image/png;base64,${png.toString('base64')}`)
    const file = path.join(OUT, `changes-${scheme}.webp`)
    fs.writeFileSync(file, Buffer.from(webp.split(',')[1], 'base64'))
    console.log(path.relative(ROOT, file), `${Math.round(clip.width)}×${Math.round(clip.height)} CSS px`, `${Math.round(fs.statSync(file).size / 1024)} KB`)
    await page.close()
  }
} finally {
  await browser.close()
  demo.close()
}
