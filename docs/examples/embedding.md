# Embedding

The embedded shell draws what one JSON pointer addresses: lines only, no outline or entry head.

## One operation

```ts
createEmbed(el, { source: { url: '/specs/petstore.yaml' }, pointer: '#/paths/~1pets/post' })
```

<LiveViewer example="docs-openapi" pointer="#/paths/~1pets/post" height="460px" />

## One field of a schema

<LiveViewer example="docs-openapi" pointer="#/components/schemas/Pet/properties/category" height="260px" />

## A GraphQL type, a Protobuf rpc, changes

<LiveViewer example="docs-graphql" pointer="#/components/objects/Book" height="360px" />

<LiveViewer example="proto" mode="changes" pointer="#/services/shop.v1.Shop/methods/GetOrder" height="420px" />

## The whole document, stacked

<LiveViewer example="docs-openapi" pointer="#" height="460px" />

## Only what a client calls, in the main viewer

The whole pet store stacked without the sidebar, schemas hidden (`hideSchemas: true`): they still show where they are used.

<LiveViewer example="docs-openapi" pane="stacked" :sidebar="false" :hide-schemas="true" height="520px" />

## The custom element

```html
<api-viewer src="/specs/petstore.yaml" pointer="#/paths/~1pets/post"></api-viewer>
<api-viewer src="/specs/petstore.yaml" pane="stacked" sidebar="false" hide-schemas></api-viewer>
```

`av-link` events carry the pointer of a clicked type name:

```js
el.addEventListener('av-link', (e) => el.setAttribute('pointer', e.detail.pointer))
```
