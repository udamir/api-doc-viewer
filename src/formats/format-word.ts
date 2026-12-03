/** schema formats read as JSON Schema (AsyncAPI `schemaFormat`; empty means the default) */
export const JSON_FORMATS = /^(application\/(schema\+json|schema\+yaml|vnd\.aai\.asyncapi|vnd\.oai\.openapi)|$)/

/** the reader's word for a schema format (`Avro 1.9.0`, `Protobuf 3`, `OpenAPI 3.0`); undefined for JSON Schema */
export function formatWord(f: unknown): string | undefined {
  if (typeof f !== 'string') return undefined
  const v = f.match(/version=([\w.]+)/)?.[1]
  if (/avro/.test(f)) return `Avro${v ? ' ' + v : ''}`
  if (/raml/.test(f)) return `RAML${v ? ' ' + v : ''}`
  if (/openapi/.test(f)) return `OpenAPI${v ? ' ' + v.replace(/\.0$/, '').replace(/^(\d+\.\d+)\.\d+$/, '$1') : ''}`
  if (JSON_FORMATS.test(f)) return undefined
  if (/protobuf/.test(f)) return `Protobuf${v ? ' ' + v : ''}`
  return f
}
