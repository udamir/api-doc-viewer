// HTML pieces shared by the viewer and the stack: escaping (text and attributes) and entry badges.
import type { EntryRef } from '../core/types'

/** text or an attribute value, escaped */
export const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/** an entry's method or kind badge (`GET`, `SCHEMA`, `RPC`) */
export const badgeHtml = (badge: EntryRef['badge'], large = false): string =>
  badge
    ? `<span class="av-badge av-b-${esc(badge.tone)} av-tok-${esc(badge.token ?? 'other')}${large ? ' av-badge-lg' : ''}">${esc(badge.text)}</span>`
    : ''
