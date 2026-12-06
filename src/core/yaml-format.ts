/**
 * YAML text of example values: the only module that imports the YAML writer (js-yaml), so the writer can be swapped
 * in this one file. Every key, scalar and layout of the examples' YAML comes from `dump` with these options:
 * - `lineWidth: -1`: no folding of long strings (a line of the value is a line of the text);
 * - `noRefs: true`: a value seen twice is written twice, never as an `&anchor` / `*alias`;
 * - `sortKeys: false`: the keys in the value's order;
 * - `quotingType: '"'`: a string that needs quotes gets JSON-like double quotes (`"yes"`, `"1.0"`), not `'…'`;
 * - the rest js-yaml's defaults: block style everywhere (`flowLevel: -1`, empty `{}` / `[]` flow), a 2-space indent
 *   with items indented under their key, YAML 1.1 words (`yes`, `on`, `n`) quoted, multiline strings as literal
 *   blocks (`|-`, `|`, `|+`).
 */
import { dump, type DumpOptions } from 'js-yaml'

const OPTIONS: DumpOptions = { lineWidth: -1, noRefs: true, sortKeys: false, quotingType: '"' }

/** a value as YAML text (ends with a line break, as js-yaml writes it) */
export const yamlText = (v: unknown): string => dump(v, OPTIONS)

/** a scalar (or an empty `{}` / `[]`) as YAML lines: one, or a block scalar's header and its lines (indented by 2) */
export const yamlScalarLines = (v: unknown): string[] => dump(v, OPTIONS).slice(0, -1).split('\n')

/** an object key as YAML (plain or quoted), without its colon */
export const yamlKey = (k: string): string => dump({ [k]: 0 }, OPTIONS).slice(0, -': 0\n'.length)
