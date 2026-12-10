/**
 * The comparison worker of the published package: a self-contained module next to the package entry
 * (dist/api-doc-viewer.worker.js). The URL is relative to this module, so the consumer's bundler (Vite, webpack 5, Rollup with
 * import.meta.url assets) copies the file as an asset.
 */
export function defaultWorker(): Worker {
  const url = new URL('./api-doc-viewer.worker.js', import.meta.url)
  return new Worker(url, { type: 'module' })
}
