/** A host's buttons on each entry (Copy link, Open in…): the shells draw them, the host does the rest. */
import type { FileInfo } from '../core/files'
import type { EntryRef } from '../core/types'
import type { TitleAction } from '../lines/model'
import type { Mode, Session } from '../session/session'

/** a button: its id (the `action` event's), its accessible name and tooltip, a built-in icon (default 'more') */
export type EntryAction = TitleAction

/** the entry a button is on */
export interface EntryActionContext {
  /** the entry (its id an entry key in a workspace) */
  entry: EntryRef
  /** a workspace: the entry's file */
  file?: FileInfo
  /** the mode shown */
  mode: Mode
  /** the entry's pointer in its file */
  pointer: string
  /** its address: `#/paths/~1orders/post`, in a workspace `orders#/paths/~1orders/post` (the file's id before `#`) */
  address: string
}

/** the same buttons on every entry, or the buttons of each entry */
export type EntryActions = readonly EntryAction[] | ((c: EntryActionContext) => readonly EntryAction[])

/** a button was pressed: on which entry, and the button (a host places a popover or a toast by it) */
export type EntryActionEvent = EntryActionContext & { id: string; anchor: HTMLElement }

/** the context of an entry's buttons */
export function actionContext(session: Session, e: EntryRef, mode: Mode): EntryActionContext {
  const file = e.file !== undefined ? session.file(e.file) : undefined
  return {
    entry: e,
    ...(file ? { file } : {}),
    mode,
    pointer: e.pointer,
    address: `${e.file ?? ''}#${e.pointer}`,
  }
}

/** an entry's buttons */
export const actionsOf = (actions: EntryActions | undefined, c: EntryActionContext): readonly EntryAction[] =>
  !actions ? [] : typeof actions === 'function' ? actions(c) : actions
