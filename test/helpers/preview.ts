// The preview's painting without a canvas: a context that records the rectangles drawn, and a palette whose colour
// names say what each rectangle is (t1…t10 tokens, add / remove / change / missing backgrounds, band, bar, sev1…sev6
// the gutter, sevbg1…sevbg6 an aggregated row's background).
import type { Palette } from '../../src/lines/preview'

/** a canvas context that records the rectangles drawn and their colours */
export function recorder() {
  const rects: { x: number; y: number; w: number; h: number; style: string; alpha: number }[] = []
  return {
    rects,
    fillStyle: '' as string | CanvasGradient | CanvasPattern,
    globalAlpha: 1,
    fillRect(x: number, y: number, w: number, h: number) {
      rects.push({ x, y, w, h, style: String(this.fillStyle), alpha: this.globalAlpha })
    },
    clearRect() {},
  }
}

export function palette(): Palette {
  return {
    tokens: Array.from({ length: 10 }, (_, i): [string, number] => ['t' + (i + 1), 1]),
    bg: [
      ['add', 1],
      ['remove', 1],
      ['change', 1],
      ['missing', 1],
    ],
    band: ['band', 1],
    bar: ['bar', 1],
    sev: Array.from({ length: 6 }, (_, i): [string, number] => ['sev' + (i + 1), 1]),
    sevBg: Array.from({ length: 6 }, (_, i): [string, number] => ['sevbg' + (i + 1), 1]),
  }
}
