/**
 * Row offsets as a Fenwick (binary indexed) tree: O(log n) for "offset of row i", "row at y" and "row i changed
 * height". Rebuilt in O(n) when rows are inserted or removed (an expand), which is cheap next to building rows.
 */
export class HeightIndex {
  private tree = new Float64Array(1)
  private heights = new Float64Array(0)
  private n = 0
  private mask = 1

  build(heights: ArrayLike<number>): void {
    this.n = heights.length
    this.heights = Float64Array.from(heights)
    const t = new Float64Array(this.n + 1)
    for (let i = 0; i < this.n; i++) {
      const j = i + 1
      t[j]! += this.heights[i]!
      const k = j + (j & -j)
      if (k <= this.n) t[k]! += t[j]!
    }
    this.tree = t
    this.mask = 1
    while (this.mask * 2 <= this.n) this.mask *= 2
  }

  get size(): number {
    return this.n
  }

  heightOf(i: number): number {
    return this.heights[i] ?? 0
  }

  set(i: number, h: number): void {
    const d = h - this.heights[i]!
    if (!d) return
    this.heights[i] = h
    for (let j = i + 1; j <= this.n; j += j & -j) this.tree[j]! += d
  }

  /** top of row i (sum of heights of rows before it) */
  offsetOf(i: number): number {
    let s = 0
    for (let j = Math.min(i, this.n); j > 0; j -= j & -j) s += this.tree[j]!
    return s
  }

  get total(): number {
    return this.offsetOf(this.n)
  }

  /** index of the row that contains y (clamped) */
  indexAt(y: number): number {
    if (y <= 0 || !this.n) return 0
    let pos = 0
    let rem = y
    for (let step = this.mask; step; step >>= 1) {
      const next = pos + step
      if (next <= this.n && this.tree[next]! <= rem) {
        pos = next
        rem -= this.tree[next]!
      }
    }
    return Math.min(pos, this.n - 1)
  }
}
