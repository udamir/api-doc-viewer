/**
 * The common line model (docs/architecture/05 §5.2): what every format adapter emits and every line component draws.
 * Plain data, so it is built in the worker and sent once.
 */

export type Severity = 'breaking' | 'risky' | 'non-breaking' | 'deprecated' | 'annotation' | 'unclassified'
export type LineAction = 'same' | 'add' | 'remove' | 'change' | 'rename'
/** a token that exists only after (`add`) or only before (`remove`); absent = on both sides */
export type TokenMark = 'add' | 'remove'

export type TokenKind =
  | 'name'
  | 'deprecatedName'
  | 'type'
  | 'label'
  | 'note'
  | 'text'
  | 'description'
  | 'detailLabel'
  | 'code'
  | 'chip'
  | 'choice'
  | 'choiceOn'
  | 'method'
  | 'status'
  | 'pill'
  | 'required'
  | 'deprecated'
  | 'info'
  | 'error'
  | 'warning'
  | 'argument'
  | 'caption'
  | 'expander'

export interface Token {
  kind: TokenKind
  text: string
  mark?: TokenMark
  /**
   * a marked token that is one side of a replaced value (the removed and the added run of one change, or a flag
   * switched on or off in a changed line): drawn as old / new (`lb-was` / `lb-now`), not as a removal and an addition
   */
  replaced?: boolean
}

export interface Change {
  action: LineAction
  severity?: Severity
  /** inside an added or removed parent: carries its tint, not its own change */
  inherited?: boolean
}

export interface ChoiceOption {
  label: string
  selected?: boolean
  mark?: TokenMark
  /** changes inside the option */
  changes?: number
  severity?: Severity
}

export type LineKind = 'line' | 'section' | 'fold' | 'choices'

export interface Line {
  kind: LineKind
  depth: number
  change: Change
  tokens: Token[]
  /** section: title and subtitle */
  title?: string
  subtitle?: string
  /** section that is a response (status code title) */
  response?: boolean
  /** fold: what is folded ("2 fields") */
  folded?: string
  /** choices: the option strip */
  choices?: ChoiceOption[]
  /** shown in documentation only (an unchanged line a fold stands for in changes) */
  docOnly?: boolean
  /** the line starts closed (expander ▸) */
  closed?: boolean
  /** a cycle (a type that contains itself): the engine row id, to show its fields on demand */
  cycle?: string
  /** choices: the id of this option strip (its options' lines name it in `opts`) */
  group?: number
  /** the options this line belongs to, outermost first: [strip group, option index] */
  opts?: [number, number][]
  /** a named thing that is not a field (a server, a security scheme): no required / optional badge */
  entity?: boolean
  /** an example (a body's, a response's, a message's): never drawn in the lines; its place (block, tab, sidebar) shows it */
  example?: boolean
}

// ---- layout output -------------------------------------------------------------------------------------------------

export type ViewMode = 'docs' | 'side-by-side' | 'inline'
/**
 * How a comparison colours a replaced value (api-viewer-next#006): 'changed' (the default) in a colour of its own on
 * both sides, the old one struck; 'added-removed' the old one as removed (red, struck) and the new one as added (green).
 * Added and removed things keep green and red either way.
 */
export type ChangeMarks = 'changed' | 'added-removed'
export type LineRole = 'field' | 'detail' | 'operation' | 'heading' | 'part' | 'caption' | 'section' | 'fold'
export type ChevronState = 'none' | 'space' | 'open' | 'closed'

export interface SwitchOption {
  /** what the segment shows (a status code for responses) */
  label: string
  /** full text for lists and tooltips ("412 Precondition Failed") */
  full: string
  selected: boolean
  action: 'same' | 'add' | 'remove'
  changes: number
  severity?: Severity
  /** index in the owner's option list (selection key) */
  index: number
  /** an option without fields of its own (a plain type): shown, not selectable */
  fixed?: boolean
}

export interface SwitchModel {
  kind: 'responses' | 'choices'
  /** state key of the selection */
  key: string
  options: SwitchOption[]
}

/** a token as a view shows it: the switch and layout-only kinds are added by layout */
export type ViewToken =
  | (Token & { switch?: undefined })
  | { kind: 'switch'; text: ''; switch: SwitchModel; mark?: undefined }
  | { kind: 'star' | 'requiredText' | 'heading' | 'responseName' | 'break' | 'badge'; text: string; mark?: TokenMark; replaced?: boolean }
  /** the entry's problem counts at the right end of its title line (`2 errors`, `1 warning`) */
  | { kind: 'errorCount' | 'warningCount'; text: string; mark?: undefined }
  /** a host's buttons at the right end of the entry's title line */
  | { kind: 'actions'; text: ''; actions: readonly TitleAction[]; mark?: undefined }
  /** alternative types (`string or integer or null`) as fixed segments: shown, not selectable */
  | { kind: 'types'; text: ''; parts: { text: string; mark?: TokenMark; replaced?: boolean }[]; mark?: undefined }
  /** a section's Schema | Example tabs, on its Body / Payload line (examples 'tab') */
  | { kind: 'exampleTabs'; text: ''; tabs: ExampleTabsModel; mark?: undefined }

/** a host's button on an entry's title line: its id (the event's), its accessible name and a built-in icon */
export interface TitleAction {
  id: string
  /** the accessible name and the tooltip */
  label: string
  /** a built-in icon (no host markup is drawn); default 'more' */
  icon?: 'link' | 'copy' | 'external' | 'more'
}

/** the Schema | Example tabs of a section */
export interface ExampleTabsModel {
  /** the section kind the choice is kept for (request, response, message) */
  kind: string
  /** what the tabs name (`Request body`, `200 OK`) */
  label: string
  on: 'schema' | 'example'
  /** a comparison: the colour of the change in the section's examples */
  dot?: 'add' | 'rem' | 'chg'
  /** the dot in words: its tooltip and label (`Example changed: 3 changes`) */
  dotTitle?: string
  /** the ids of the tabs and of the Example panel */
  id: string
}

export interface Frame {
  /** px from the cell's left edge (before the indent offset of the operation block) */
  left: number
  /** depth of the block's parent (colour and shade per level) */
  level: number
  first: boolean
  last: boolean
  /** deeper than 4 levels: no more shade */
  deep: boolean
  /** the block's parent was added or removed: its frame exists on one side only */
  action?: 'add' | 'remove'
  /** tree style: the line is a direct child of the block (a connector runs to it) */
  elbow?: boolean
  /** tree style: the last direct child (the block's line ends at it) */
  end?: boolean
  /** tree style: a line below the last direct child (no line) */
  after?: boolean
}

export interface Cell {
  /** left padding in px */
  indent: number
  frames: Frame[]
  chevron: ChevronState
  tokens: ViewToken[]
  /** the line does not exist on this side (hatched) */
  missing: boolean
}

export interface LineView {
  /** a cycle line whose fields can be shown on demand: the engine row id */
  cycle?: string
  /** the entry's own root line (an API, a schema, a type): not a field, so not optional */
  root?: boolean
  /** in a section whose example is in a column beside it (examples 'block'): the line leaves the column's room */
  exCol?: boolean
  key: string
  role: LineRole
  depth: number
  change: Change
  glyph: string
  hint: string
  /** first line of an added or removed block (later lines show no glyph) */
  firstOfRun: boolean
  expandable: boolean
  expanded: boolean
  /** section title and subtitle (role section) */
  title?: string
  subtitle?: string
  cells: Cell[]
  /** the name opens a block (bold) */
  parent: boolean
}
