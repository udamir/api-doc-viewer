// Array helpers for lists of any length: `a.push(...b)` and `a.splice(i, n, ...b)` pass every item as an argument and
// overflow the call stack past ~100k items (the lines of a huge entry).

/** append the items of `xs` to `out`; returns `out` */
export function append<T>(out: T[], xs: Iterable<T>): T[] {
  for (const x of xs) out.push(x)
  return out
}

/** replace `count` items of `arr` from `start` with `xs`, in place */
export function replaceRange<T>(arr: T[], start: number, count: number, xs: readonly T[]): void {
  // the same number of items (a reorder): written in place, O(count) instead of moving the whole tail
  if (xs.length === count) {
    for (let k = 0; k < count; k++) arr[start + k] = xs[k]!
    return
  }
  const tail = arr.splice(start + count)
  arr.length = start
  append(arr, xs)
  append(arr, tail)
}
