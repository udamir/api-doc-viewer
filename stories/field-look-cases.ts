// The three cases the field look was reviewed on: real engine output (the e2e fixtures). Used by the Overview page.
import docsFixture from './fixtures/e2e/openapi-3.0-kitchen-sink.json'
import changesFixture from './fixtures/e2e/openapi-3.0-changes.json'
import books31 from './fixtures/e2e/openapi-3.1-kitchen-sink.json'

export const DOCS = docsFixture.docs.find((c) => c.title === 'GET /patients/{patientId}')!
export const CHANGES = changesFixture.changes.find((c) => c.title === 'GET /patients')!
/** list and object fields with their own rules and examples (authors, labels, price) */
export const BOOKS = books31.docs.find((c) => c.title === 'GET /books')!
