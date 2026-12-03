---
layout: home
hero:
  name: api-doc-viewer
  text: One viewer for API documents and their changes
  tagline: OpenAPI, AsyncAPI, GraphQL, Protocol Buffers and JSON Schema — documentation of one version, or the classified changes between two, side by side or inline. No framework, one stylesheet.
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: Try the demo
      link: /demo
    - theme: alt
      text: Examples
      link: /examples/
features:
  - icon: 📚
    title: Every format, one reading
    details: Fields with their types, rules and examples, requests and responses, choices, problems in the document — the same vocabulary for OpenAPI 3.0–3.2, AsyncAPI 2.x–3.0, GraphQL SDL, proto2 / proto3 / editions and JSON Schema draft-04 to 2020-12.
  - icon: 🔍
    title: Changes, classified
    details: Two versions compared by api-smart-diff — breaking, risky, non-breaking, deprecated, annotation — marked on the words that changed, with filters, next / previous change and per-entry counts.
  - icon: ⚡
    title: Dynamic rendering, no limits
    details: Parsing and comparison run in a Web Worker; only the lines in view are in the DOM, in one entry or a stack of thousands, and recursive types, repeats and deeper levels open in place on demand.
  - icon: 🧩
    title: Embed anywhere
    details: One operation, schema or field by JSON pointer, lines only; layouts that combine (sidebar, stacked, examples column); a session shared by every viewer on the page. Light and dark themes, one page-wide style for every viewer on the page.
---

<LiveViewer example="openapi" mode="changes" height="560px" />
