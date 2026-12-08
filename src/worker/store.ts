// What the worker keeps across loads, by content id (a git blob id the host gives): the texts, so the page sends
// each content once; each text's parsed document, so an unchanged file is not parsed again; and each file's bundle,
// keyed by the contents of the files it uses, so an unchanged closure is not bundled again. Least recently used
// first out, by the texts' total length; a request that names a content the store dropped is answered with `need`.

/** a parse kept: the document, or why it could not be read */
export interface ParsedEntry {
  doc?: unknown
  error?: { kind: string; message: string }
}

interface Item {
  text: string
  /** parses by the kind of file it was read as (the name's extension decides between YAML, GraphQL and Protobuf) */
  parsed?: Map<string, ParsedEntry>
}

/** the texts' total length the store keeps (about 3 sides at the default limit of 10,000,000 characters) */
export const STORE_BUDGET = 32_000_000

export class ContentStore {
  private items = new Map<string, Item>()
  private size = 0
  /** bundles by a key of the file and the contents of its closure */
  private bundles = new Map<string, unknown>()
  constructor(private budget = STORE_BUDGET) {}

  has(content: string): boolean {
    return this.items.has(content)
  }

  /** the text of a content (and it becomes the most recently used) */
  text(content: string): string | undefined {
    const it = this.items.get(content)
    if (!it) return undefined
    this.items.delete(content)
    this.items.set(content, it)
    return it.text
  }

  put(content: string, text: string): void {
    const it = this.items.get(content)
    if (it) {
      this.items.delete(content)
      this.items.set(content, it)
      return
    }
    this.items.set(content, { text })
    this.size += text.length
    this.trim(content)
  }

  parsed(content: string, kind: string): ParsedEntry | undefined {
    return this.items.get(content)?.parsed?.get(kind)
  }

  setParsed(content: string, kind: string, p: ParsedEntry): void {
    const it = this.items.get(content)
    if (!it) return
    ;(it.parsed ??= new Map()).set(kind, p)
  }

  bundle<T>(key: string): T | undefined {
    return this.bundles.get(key) as T | undefined
  }

  setBundle(key: string, value: unknown): void {
    this.bundles.delete(key)
    this.bundles.set(key, value)
    // bundles hold documents made of the stored ones: as many as files a few loads have
    while (this.bundles.size > 1000) this.bundles.delete(this.bundles.keys().next().value!)
  }

  /** drop the least recently used contents until the texts fit (never the one just put) */
  private trim(keep: string) {
    for (const [k, it] of this.items) {
      if (this.size <= this.budget) break
      if (k === keep) continue
      this.items.delete(k)
      this.size -= it.text.length
    }
  }

  clear(): void {
    this.items.clear()
    this.bundles.clear()
    this.size = 0
  }
}

/** the store of this worker (or of the page, with `worker: false`) */
export const store = new ContentStore()
