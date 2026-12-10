/**
 * File sets: every file of a folder at one version, as a host that reads a repository has them (a path, a text and an
 * id of the content, such as a git blob id), and the reader a host gives for files the viewer reads on demand (an
 * embed of one operation, references that leave the set). Pure: used on the page and in the worker.
 */
import type { FilePairing } from './files'
import { validFileId } from './files'

/** one file of a set: a repository path (also its id), its text, and an id of its content */
export interface SetFile {
  /** `/`-separated, no leading `/`, no `.` or `..` segments: the file's id, its address prefix, the base of its refs */
  path: string
  /**
   * the name shown wherever the viewer names the file (sidebar, overview, stack band, search, comparison), exactly as
   * given; default the path (`protos/v1/orders.proto`)
   */
  title?: string
  /** the text; absent when `error` says why it could not be read */
  text?: string
  /** an id of the content (a git blob id, a hash): equal ids mean equal texts, so parsing, bundling and diffing are reused */
  content?: string
  /** a host-side read error, shown as the file's error */
  error?: { kind: 'forbidden' | 'too-large' | 'unavailable'; message: string }
}

/** every file of a folder at one version */
export interface FileSet {
  files: readonly SetFile[]
  /** the folder the set covers (a path, no trailing `/`): a ref that leaves it is a miss (read by `read`, else a problem) */
  root?: string
  /**
   * the spec files to show; default: every file with a format marker that no other such file references. In a
   * comparison a root may be absent from one side (named by the other side's files): that side shows nothing for it,
   * and the file is added or removed
   */
  roots?: readonly string[]
  /** false: the host's listing stopped early (the files shown may be part of the folder) */
  complete?: boolean
  /**
   * Protobuf: the folders `.proto` import paths are relative to (protoc's `-I`), repository paths, first match wins;
   * default `[root]` (the repository root without one). Each `.proto` file is a file of its own, built with the files it
   * imports; an import that is not one of the set's files is read under each folder in turn through the reader.
   */
  proto?: { importRoots?: readonly string[] }
}

/** how much one side of a set or an embed's closure may hold */
export interface WorkspaceLimits {
  /** files (default 200) */
  maxFiles?: number
  /** the texts' total length, in characters (default 10,000,000) */
  maxBytes?: number
  /** the longest chain of references from a shown file (default 32) */
  maxDepth?: number
}

/** the limits a file set and an embed's reader load with unless the host gives others */
export const DEFAULT_LIMITS: Required<WorkspaceLimits> = { maxFiles: 200, maxBytes: 10_000_000, maxDepth: 32 }

/** what a reader returns for a path: its text, or the text with a name and a content id */
export type FileContent = string | { text: string; name?: string; content?: string }

/** what a reader is told about a read */
export interface FileReadContext {
  /** 'doc' a set or an embed's entry; a comparison: the version */
  side: 'doc' | 'before' | 'after'
  /** the file whose reference asks for it (absent for an embed's entry) */
  from?: string
  /** the reference as written */
  ref?: string
  /** aborted when the load is superseded or the session destroyed */
  signal: AbortSignal
}

/**
 * Reads a file by its repository path (resolved, normalised: `specs/common.yaml`). `null`: there is no such file. A
 * `FileReadError` says why it could not be read (shown as a problem on the reference's line).
 */
export type FileReader = (path: string, ctx: FileReadContext) => Promise<FileContent | null>

/** why a reader could not read a file */
export class FileReadError extends Error {
  readonly kind: 'forbidden' | 'outside-scope' | 'remote' | 'too-large' | 'unavailable'
  constructor(kind: FileReadError['kind'], message: string) {
    super(message)
    this.name = 'FileReadError'
    this.kind = kind
  }
}

/** one set loaded: its spec files shown, the files they reference inline */
export interface FileSetInput {
  set: FileSet
  /** files outside the set: references that leave it */
  read?: FileReader
  limits?: WorkspaceLimits
}

/** two sets compared, file by file (paired by path) */
export interface FileSetCompareInput {
  before: FileSet
  after: FileSet
  labels?: [string, string]
  /** default with sets: 'path' (by path only; no base-name pass) */
  pairs?: FilePairing
  read?: { before?: FileReader; after?: FileReader }
  limits?: WorkspaceLimits
}

/** one file opened by its path, its references read on demand (an embed of one operation of a split spec) */
export interface FileEntryInput {
  entry: string
  read: FileReader
  limits?: WorkspaceLimits
}

/**
 * A file the viewer read but does not list as a file of its own: `inline` a file referenced by a shown file (its
 * definitions are drawn where they are used), `unused` a file with no format marker that nothing references
 */
export interface SourceInfo {
  path: string
  role: 'inline' | 'unused'
  /** the shown files (ids) that reference it, directly or through other files */
  usedBy: string[]
  /** a comparison: the version it is in */
  side?: 'before' | 'after'
  /** read on demand (not one of the set's files) */
  read?: boolean
  error?: { kind: string; message: string }
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

const isSet = (x: unknown): x is FileSet => isObj(x) && Array.isArray(x.files)
export const isSetInput = (x: unknown): x is FileSetInput => isObj(x) && isSet(x.set)
export const isSetCompare = (x: unknown): x is FileSetCompareInput => isObj(x) && isSet(x.before) && isSet(x.after)
export const isEntryInput = (x: unknown): x is FileEntryInput => isObj(x) && typeof x.entry === 'string' && typeof x.read === 'function'

/** a path under a folder (the folder itself excluded); no folder: every path */
const underRoot = (path: string, root: string | undefined): boolean => !root || path.startsWith(root + '/')

/**
 * A set checked before it is sent: every path valid and once, under its root, `roots` among its paths (a side of a
 * comparison: valid paths, checked against both sides with `checkRoots`), within the limits. Returns the error's
 * text, or undefined.
 */
export function checkSet(
  set: FileSet,
  limits: Required<WorkspaceLimits>,
  side?: 'before' | 'after',
): { kind: string; message: string } | undefined {
  const where = side ? ` (${side})` : ''
  const root = set.root?.replace(/\/+$/, '') || undefined
  if (root !== undefined && !validFileId(root)) return { kind: 'input', message: `set root "${set.root}"${where}: not a repository path` }
  for (const r of set.proto?.importRoots ?? []) {
    const p = r.replace(/\/+$/, '')
    if (p !== '' && !validFileId(p)) return { kind: 'input', message: `proto import root "${r}"${where}: not a repository path` }
  }
  const seen = new Set<string>()
  let bytes = 0
  for (const f of set.files) {
    if (!validFileId(f.path))
      return {
        kind: 'input',
        message: `file path "${f.path}"${where}: no ":", "#", "?", whitespace, leading or trailing "/", empty, "." or ".." segments`,
      }
    if (seen.has(f.path)) return { kind: 'input', message: `file path "${f.path}"${where} is given twice` }
    if (!underRoot(f.path, root)) return { kind: 'input', message: `file path "${f.path}"${where} is not under the set's root "${root}"` }
    seen.add(f.path)
    bytes += f.text?.length ?? 0
  }
  for (const r of set.roots ?? []) {
    if (!validFileId(r)) return { kind: 'input', message: `root "${r}"${where}: not a repository path` }
    if (!side && !seen.has(r)) return { kind: 'input', message: `root "${r}"${where} is not one of the set's files` }
  }
  if (set.files.length > limits.maxFiles)
    return { kind: 'too-large', message: `${set.files.length} files${where}: more than the limit of ${limits.maxFiles} (limits.maxFiles)` }
  if (bytes > limits.maxBytes)
    return { kind: 'too-large', message: `${bytes} characters${where}: more than the limit of ${limits.maxBytes} (limits.maxBytes)` }
  return undefined
}

/**
 * The roots of two sets compared: each root a file of either side (a root absent from one side is a file added or
 * removed). Returns the error's text, or undefined.
 */
export function checkRoots(before: FileSet, after: FileSet): { kind: string; message: string } | undefined {
  const paths = new Set([...before.files, ...after.files].map((f) => f.path))
  for (const [set, side] of [
    [before, 'before'],
    [after, 'after'],
  ] as const)
    for (const r of set.roots ?? [])
      if (!paths.has(r)) return { kind: 'input', message: `root "${r}" (${side}) is a file of neither version` }
  return undefined
}
