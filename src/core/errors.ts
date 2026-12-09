// What the viewer reads of anything thrown: a converter's, a worker's or a host's error.

/** the message of anything thrown (an error's message, else the value as text) */
export const messageOf = (e: unknown): string => String((e as { message?: unknown } | null | undefined)?.message ?? e)

/** whether a converter refused the document (a format or version it does not read) */
export const isUnsupported = (e: unknown): boolean => (e as { name?: unknown } | null | undefined)?.name === 'UnsupportedSpecError'
