import { entryDiff, groupChanges } from '../core/diff-index'
import { get, isObject } from '../core/pointer'
import { sliceDocument } from '../core/slice'
import { EXTENDED_BY, type ChangeRecord, type EntryRef, type Pointer } from '../core/types'
import { detectFormat, loadAdapter } from '../formats/registry'
import { isUnsupported, messageOf } from '../core/errors'
import { toDocument } from './convert'
import { compareSession, docSession, type HandlerSession } from './docs'
import type { DocKey, Request, Response } from './protocol'
import { outlineFacts } from './facts'
import {
  cancelled,
  handleEntryInfo,
  handleExamples,
  handleLines,
  handleLocate,
  LinesCache,
  defaultCache,
  type LinesLoopOptions,
  type LinesSession,
} from './lines'
import { isNodeId, nodeEntry, resolvePointer } from './nodes'
import { handleValueDiff } from './value-diffs'
import { loadWorkspace } from './workspace'
import { searchSession } from './search'
import { handleUsage } from './usage-request'

let gen = 0

type SliceReq = Extract<Request, { type: 'slice' | 'subtree' }>

export interface Handler {
  /**
   * Everything proportional to document size: conversion, comparison, diff index, outlines and entry slices. Runs in
   * the worker; the same function runs in the page when workers are disabled.
   */
  handle(req: Request, emit?: (res: Response) => void, o?: LinesLoopOptions): Promise<Response>
  /** the current comparison's change records (scripts and tests) */
  debugIndex(file?: string): { changes: ChangeRecord[]; merged: unknown } | undefined
}

/**
 * A handler with its own documents and lines cache: the worker holds one; each session without a worker
 * (`worker: false`) holds its own, so two sessions on a page never see each other's documents.
 */
export function createHandler(cache: LinesCache = new LinesCache()): Handler {
  /** the documents of a load or comparison (one document, or a comparison) */
  let main: HandlerSession | undefined
  /** a workspace: the documents of each file (a comparison: of each pair), by file id */
  let files = new Map<string, HandlerSession>()
  /** the documents a request reads: a workspace file's (`file`), else the load's */
  const sessionOf = (req: { file?: string }): HandlerSession | undefined => (req.file !== undefined ? files.get(req.file) : main)

  /** an entry of a document, or a node entry (a value drawn as a type) when the document has a value there */
  const entryRef = (session: HandlerSession | undefined, doc: DocKey, id: string): EntryRef | undefined => {
    if (!session) return undefined
    if (isNodeId(id)) {
      const e = nodeEntry(id)
      return get(session.docs[doc], e.pointer) === undefined ? undefined : e
    }
    return session.outlines[doc]?.entries.get(id) ?? session.adapter.outline(session.docs[doc]).entries.get(id)
  }

  /** an entry's slice (or a subtree), as the slice response carries it; in the worker for the lines request too */
  function sliceOf(req: SliceReq, t0: number, session = sessionOf(req)): Response {
    if (!session) return { id: req.id, type: 'error', kind: 'parse', message: 'nothing loaded' }
    const doc = session.docs[req.doc]
    let roots: Pointer[]
    let changes: ChangeRecord[] | undefined
    if (req.type === 'slice') {
      const e = entryRef(session, req.doc, req.entry)
      if (!e) return { id: req.id, type: 'error', kind: 'parse', message: `no entry ${req.entry}` }
      roots = e.kind === 'node' ? [e.pointer] : (session.adapter.slicePointers?.(e) ?? [e.pointer])
      const ids = session.diff?.entries.get(req.entry)?.changes
      changes = ids && session.diff ? ids.map((i) => session!.diff!.changes[i]!) : undefined
    } else roots = req.pointers
    // a subtree fetch: the stubbed subtrees and their references, without the root members the main thread has
    const sl = sliceDocument(doc, roots, req.type === 'slice' && req.full ? Number.POSITIVE_INFINITY : undefined, req.type === 'slice')
    // what needs the whole document (schemas that extend a discriminator parent), per side
    if (req.type === 'slice' && session.adapter.extendedBy && isObject(sl.doc)) {
      const side = (d: unknown) => session!.adapter.extendedBy!(d, sl.doc)
      const ext =
        req.doc === 'merged'
          ? { before: side(session.docs.before), after: side(session.docs.after) }
          : { before: side(doc), after: side(doc) }
      if (Object.keys(ext.before).length || Object.keys(ext.after).length) (sl.doc as Record<string, unknown>)[EXTENDED_BY] = ext
    }
    const d = req.doc === 'merged' && session.diff ? entryDiff(session.diff.marks, session.diff.subtree, sl, changes) : undefined
    const all = session.problems[req.doc] ?? []
    const problems = all.filter((p) => sl.roots.some((r) => p.pointer === r || p.pointer.startsWith(r + '/')))
    return {
      id: req.id,
      type: 'slice',
      doc: sl.doc,
      diff: d,
      stubs: sl.stubs.length,
      roots: sl.roots,
      ...(problems.length ? { problems } : {}),
      ms: performance.now() - t0,
    }
  }

  const linesSession = (session: HandlerSession | undefined): LinesSession | undefined =>
    session && {
      format: session.format,
      adapter: session.adapter,
      outlines: session.outlines,
      summary: session.summary,
      gen: session.gen,
      ...(session.file !== undefined ? { file: session.file } : {}),
      cache,
      slice: (doc, entry) => sliceOf({ id: 0, type: 'slice', doc, entry, full: true }, performance.now(), session),
      entry: (doc, id) => entryRef(session, doc, id),
      value: (doc, pointer) => get(session?.docs[doc], pointer),
    }

  /** what a pointer addresses in a document (a comparison: the after document, then the before one) */
  function resolve(req: Extract<Request, { type: 'resolve' }>): Response {
    const s = sessionOf(req)
    if (!s) return { id: req.id, type: 'error', kind: 'parse', message: 'nothing loaded' }
    const side = (k: 'before' | 'after') => ({ side: k, doc: s.docs[k], outline: s.outlines[k] })
    const sides = req.doc === 'merged' ? [side('after'), side('before')] : [{ doc: s.docs[req.doc], outline: s.outlines[req.doc] }]
    return { id: req.id, type: 'resolved', resolution: resolvePointer(req.pointer, sides, s.outlines[req.doc]) }
  }

  async function handle(req: Request, emit?: (res: Response) => void, o: LinesLoopOptions = {}): Promise<Response> {
    const t0 = performance.now()
    try {
      if (req.type === 'slice' || req.type === 'subtree') return sliceOf(req, t0)
      if (req.type === 'cancel') {
        cancelled.add(req.target)
        return { id: req.id, type: 'error', kind: 'lines', message: 'cancelled' }
      }
      if (req.type === 'readResult') {
        return { id: req.id, type: 'error', kind: 'worker', message: 'a read answer outside a load' }
      }
      if (req.type === 'resolve') return resolve(req)
      if (req.type === 'valueDiff') return await handleValueDiff(req, o)
      if (req.type === 'lines' || req.type === 'entryInfo' || req.type === 'examples' || req.type === 'locate') {
        const ls = linesSession(sessionOf(req))
        if (!ls) return { id: req.id, type: 'error', kind: 'parse', message: 'nothing loaded' }
        if (req.type === 'lines') return await handleLines(req, ls, (c) => emit?.(c), o)
        if (req.type === 'examples') return await handleExamples(req, ls, o)
        if (req.type === 'locate') return await handleLocate(req, ls, o)
        return await handleEntryInfo(req, ls)
      }
      if (req.type === 'changes') {
        const d = sessionOf(req)?.diff
        const groups: [string, ReturnType<typeof groupChanges>][] = req.entries.map((id) => [
          id,
          groupChanges((d?.entries.get(id)?.changes ?? []).map((i) => d!.changes[i]!)),
        ])
        return { id: req.id, type: 'changes', groups }
      }
      if (req.type === 'facts') {
        const session = sessionOf(req)
        if (!session) return { id: req.id, type: 'error', kind: 'parse', message: 'nothing loaded' }
        return { id: req.id, type: 'facts', facts: outlineFacts(session.format, session.docs[req.doc], session.outlines[req.doc]) }
      }
      if (req.type === 'search') {
        const s = sessionOf(req)
        if (!s) return { id: req.id, type: 'error', kind: 'parse', message: 'nothing loaded' }
        try {
          const r = await searchSession(s, req.query, { docs: req.docs, limit: req.limit, perEntry: req.perEntry, id: req.id })
          return { id: req.id, type: 'searched', ...r }
        } finally {
          cancelled.delete(req.id)
        }
      }
      if (req.type === 'usage') {
        const s = sessionOf(req)
        if (!s) return { id: req.id, type: 'error', kind: 'parse', message: 'nothing loaded' }
        return await handleUsage(req, s, files)
      }
      if (req.type === 'workspace') {
        const w = await loadWorkspace(req, gen + 1, o.read ? { read: o.read } : {})
        if ('type' in w) return { ...w, id: req.id }
        gen++
        cache.drop()
        main = undefined
        files = w.sessions
        return { ...w.response, id: req.id, ms: performance.now() - t0 }
      }
      if (req.type === 'load') {
        const document = await toDocument(req.input)
        const format = detectFormat(document)
        const adapter = await loadAdapter(format)
        cache.drop()
        main = docSession(document, format, adapter, ++gen)
        files = new Map()
        return { id: req.id, type: 'loaded', format, outlines: main.outlines, ms: performance.now() - t0 }
      }
      const [before, after] = await Promise.all([toDocument(req.before), toDocument(req.after)])
      const convertMs = performance.now() - t0
      const fb = detectFormat(before)
      const fa = detectFormat(after)
      if (fb !== fa) return { id: req.id, type: 'error', kind: 'unsupported', message: `Cannot compare ${fb} with ${fa}` }
      const [, adapter] = await Promise.all([import('api-smart-diff'), loadAdapter(fa)])
      const { session: next, summary } = await compareSession(before, after, fa, adapter, gen + 1)
      gen++
      cache.drop()
      main = next
      files = new Map()
      return { id: req.id, type: 'compared', format: fa, outlines: next.outlines, summary, convertMs, ms: performance.now() - t0 }
    } catch (e) {
      const kind = isUnsupported(e)
        ? 'unsupported'
        : req.type === 'load' || req.type === 'workspace'
          ? 'parse'
          : req.type === 'lines' ||
              req.type === 'entryInfo' ||
              req.type === 'examples' ||
              req.type === 'resolve' ||
              req.type === 'locate' ||
              req.type === 'changes' ||
              req.type === 'facts' ||
              req.type === 'search' ||
              req.type === 'usage' ||
              req.type === 'valueDiff'
            ? 'lines'
            : 'compare'
      return { id: req.id, type: 'error', kind, message: messageOf(e) }
    }
  }

  return {
    handle,
    debugIndex: (file) => {
      const session = file !== undefined ? files.get(file) : main
      return session?.diff ? { changes: session.diff.changes, merged: session.docs.merged } : undefined
    },
  }
}

const defaultHandler = createHandler(defaultCache)

/** the module's handler (the worker's; scripts and tests call it directly) */
export const handle = defaultHandler.handle

/** the current comparison's change records (scripts and tests) */
export const debugIndex = defaultHandler.debugIndex
