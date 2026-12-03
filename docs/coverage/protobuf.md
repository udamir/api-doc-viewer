# Protocol Buffers: Storybook coverage

What a documentation and diff viewer has to show for Protocol Buffers, per language version, and which stories show it. The checklist follows the vendor guides at protobuf.dev: [proto2](https://protobuf.dev/programming-guides/proto2/), [proto3](https://protobuf.dev/programming-guides/proto3/), [Editions](https://protobuf.dev/programming-guides/editions/) (the guide covers edition 2023 and edition 2024; the [overview](https://protobuf.dev/editions/overview/) says 2024 is the latest released edition) and the [feature reference](https://protobuf.dev/editions/features/). The reading rules are [05-line-design.md](../../../api-viewer/docs/architecture/05-line-design.md) §5.1 and §5.5.

The engine is `protoapi` 0.1.0 (`protoapi/core`, imported by `src/worker/convert.ts`), `api-smart-diff` 2.0.2 for the comparison, `src/formats/protoapi.ts` for entries and `src/lines/adapters/from-rows.ts` for lines. Every E2E story below is the engine's real output: `npx tsx test/fixtures/gen-e2e-fixtures.ts --family protobuf` then `node stories/scripts/gen-e2e-stories.mjs --family protobuf`.

## Summary

| Version | Documentation constructs | covered | partly | missing | engine: unsupported | engine: wrong | Change kinds | covered | partly | missing | engine: unsupported | engine: wrong |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| proto3 | 38 | 15 | 10 | 3 | 5 | 5 | 29 | 19 | 4 | 0 | 1 | 5 |
| proto2 | 18 | 6 | 4 | 5 | 3 | 0 | 9 | 5 | 1 | 1 | 1 | 1 |
| editions 2023 | 14 | 5 | 2 | 7 | 0 | 0 | 10 | 3 | 1 | 5 | 0 | 1 |
| editions 2024 | 7 | 0 | 3 | 4 | 0 | 0 | 5 | 0 | 3 | 2 | 0 | 0 |

proto2 and editions rows list only what differs from proto3; the shared constructs (messages, enums, maps, oneof, services, comments, json_name, deprecated, reserved) behave as in the proto3 table and are not counted twice.

The short version: messages, fields, numbers, scalar words, presence (in all three spellings), lists, maps, reserved, enums, comments, deprecation, defaults and streaming read well end to end, in every version. What a reader cannot see today is everything that lives in options and features (custom options, packed / expanded, closed enums, delimited encoding, UTF-8 validation, JSON format, symbol visibility), the file level (syntax, package, imports, file options), extensions, and the well-known types, which the engine cannot load at all. In changes, the classifier knows about almost every protobuf rule, but several classified changes have no visible line: renumbered fields and enum values, wire-required label changes, and every feature change.

### Status legend

| Status | Meaning |
| --- | --- |
| covered | a story shows the construct as §5.1 reads it, and the engine produces that reading |
| partly | shown, but part of the construct is lost, or the showcase and the engine read it differently |
| missing | no story shows it and §5.1 / §5.5 do not say how it reads: listed under [Needs a design decision](#needs-a-design-decision) |
| engine: unsupported | §5.1 / §5.5 say how it reads, but the engine drops it or cannot load the document |
| engine: wrong | the engine output contradicts protobuf semantics or §5.1 |

### Stories

| Short name | Storybook path | Source |
| --- | --- | --- |
| SC Docs › group › case | `Protobuf/Documentation/<group>` | `stories/fixtures/protobuf.json` (hand-written) |
| SC Changes › group › case | `Protobuf/Changes/<group>` | same |
| SC + Docs / SC + Changes | `Protobuf/Documentation/Coverage additions`, `Protobuf/Changes/Coverage additions` | same, added with this audit |
| Real | `Real documents/Protobuf/Shop (Protocol Buffers)/…`, `Real documents/Protobuf/Shop, docs only` | `stories/fixtures/real/protobuf-*.json` (engine) |
| E2E p3 KS | `E2E/Protobuf/proto3/Kitchen sink/Documentation` | `test/e2e/specs/protobuf/proto3/kitchen-sink/after/{common,forward,shop}.proto` |
| E2E p3 WKT | `E2E/Protobuf/proto3/Well-known types` | `test/e2e/specs/protobuf/proto3/well-known-types/after/events.proto` |
| E2E p3 Problems | `E2E/Protobuf/proto3/Problems in the document/Documentation` | `test/e2e/specs/protobuf/proto3/problems/after/broken.proto` |
| E2E p3 Changes | `E2E/Protobuf/proto3/Changes of every kind/Changes` | `test/e2e/specs/protobuf/proto3/changes/{before,after}/{types,orders}.proto` |
| E2E p2 KS | `E2E/Protobuf/proto2/Kitchen sink/Documentation` | `test/e2e/specs/protobuf/proto2/kitchen-sink/after/{options,base,tracing,library}.proto` |
| E2E p2 Changes | `E2E/Protobuf/proto2/Changes of every kind/Changes` | `test/e2e/specs/protobuf/proto2/changes/{before,after}/{base,inventory}.proto` |
| E2E e23 KS | `E2E/Protobuf/editions-2023/Kitchen sink/Documentation` | `test/e2e/specs/protobuf/editions-2023/kitchen-sink/after/{legacy,modern,accounts}.proto` |
| E2E e23 Changes | `E2E/Protobuf/editions-2023/Feature changes/Changes` | `test/e2e/specs/protobuf/editions-2023/changes/{before,after}/profiles.proto` |
| E2E e23 File | `E2E/Protobuf/editions-2023/File-level feature changed/Changes` | `test/e2e/specs/protobuf/editions-2023/file-features/{before,after}/settings.proto` |
| E2E e24 KS | `E2E/Protobuf/editions-2024/Kitchen sink/Documentation` | `test/e2e/specs/protobuf/editions-2024/kitchen-sink/after/{annotations,types,media}.proto` |
| E2E e24 Changes | `E2E/Protobuf/editions-2024/Visibility changes/Changes` | `test/e2e/specs/protobuf/editions-2024/changes/{before,after}/catalog.proto` |

Every E2E documentation page also exists for the after side of each changes pair (`…/Documentation`).

## proto3

### Documentation

| # | Construct | protobuf.dev | Stories | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| 1 | `syntax = "proto3"` line | [#simple](https://protobuf.dev/programming-guides/proto3/#simple) | none | missing | protoapi keeps `files.<file>.syntax`; `src/formats/protoapi.ts` has no file entry and the outline only says `ProtoApi 0.1` |
| 2 | `package` | [#packages](https://protobuf.dev/programming-guides/proto3/#packages) | SC Changes › Calls and messages › Package changed; E2E p3 KS (entry subtitles `shop.v1.Product`) | partly | the package is the outline title (single package) and part of each entry subtitle; no line shows it, and the hand-written "Package changed" has no engine counterpart |
| 3 | `import` | [#importing](https://protobuf.dev/programming-guides/proto3/#importing) | E2E p3 KS, E2E p3 Changes (two and three files) | partly | cross-file types resolve and expand in place; the import list itself is never shown |
| 4 | `import public` | [#importing](https://protobuf.dev/programming-guides/proto3/#importing) | E2E p3 KS (`forward.proto` re-exports `common.proto`) | partly | resolves (`shop.common.v1.Money` reached through `forward.proto`); `importFlags: public` is not shown |
| 5 | File options (`java_package`, `go_package`, `optimize_for`, custom) | [#options](https://protobuf.dev/programming-guides/proto3/#options) | E2E p3 KS (source only) | missing | kept in `files.shop.proto.options`, not shown; protoapi also drops `optimize_for = SPEED` (the default value) |
| 6 | Message options (built-in and custom) | [#options](https://protobuf.dev/programming-guides/proto3/#options) | E2E p3 KS › MSG Product | partly | shown as a raw key: `=_1 h:shop.common.v1.cacheable \| c:true`; §5.5 says options are details but not how a custom option is labelled |
| 7 | Field options: custom (`[(sensitive) = true]`) | [#customoptions](https://protobuf.dev/programming-guides/proto3/#customoptions) | E2E p3 KS › MSG Product (`owner_email`) | engine: unsupported | `properties.owner_email.options` is in the document; the field shows only `=_2 h:JSON name \| c:ownerMail` |
| 8 | Enum options and enum value options | [#enum-value-options](https://protobuf.dev/programming-guides/proto3/#enum-value-options) | E2E p3 KS › ENUM Currency | partly | the enum option is a raw, quoted detail `h:shop.common.v1.enum_doc_url \| c:"https://…"`; value options (`EUR [(display) = "Euro"]`) are dropped |
| 9 | Service options and the service comment | [#services](https://protobuf.dev/programming-guides/proto3/#services) | E2E p3 KS › RPC GetProduct | engine: unsupported | `services.shop.v1.Catalog.description` and `.options.service_tier` exist; the rpc entry has no service line and the group description is only in the outline |
| 10 | Method options (`idempotency_level`, custom) | [#options](https://protobuf.dev/programming-guides/proto3/#options) | SC Docs › Calls › Unary call with HTTP mapping; E2E p3 KS › RPC GetProduct | partly | engine: `h:Safe to retry \| c:NO_SIDE_EFFECTS` and `h:shop.common.v1.timeout_ms \| c:500`; showcase: `h:Safe to retry \| x:yes, no side effects` |
| 11 | Oneof options and the oneof comment | [#oneof](https://protobuf.dev/programming-guides/proto3/#oneof) | E2E p3 KS › MSG Product (`delivery`) | engine: unsupported | `oneofs.delivery.description` and `.options` are not read by the adapter |
| 12 | Custom option definitions (`extend google.protobuf.FieldOptions { … }`) | [#customoptions](https://protobuf.dev/programming-guides/proto3/#customoptions) | E2E p3 KS › EXT api_owner … EXT exclusive_ui | engine: unsupported | each is an entry with one line, `=_0 l:sensitive \| t:extension` (+ its comment); extendee, number and type are not shown (see engine gap G9) |
| 13 | Messages | [#simple](https://protobuf.dev/programming-guides/proto3/#simple) | SC Docs › Messages and fields; E2E p3 KS; Real | covered | `=_0 l:Product`, comment, fields |
| 14 | Nested messages | [#nested](https://protobuf.dev/programming-guides/proto3/#nested) | E2E p3 KS › MSG Variant, MSG Product (`variants`) | covered | entry `MSG Variant` with subtitle `shop.v1.Product.Variant`; expanded in place in the owner |
| 15 | The 15 scalar types | [#scalar](https://protobuf.dev/programming-guides/proto3/#scalar) | SC + Docs › Every scalar type; SC Docs › Messages and fields › Message fields; E2E p3 KS › MSG Scalars | partly | words match `PROTO_WORD` in `from-rows.ts`; the engine has no `string in JSON` / `base64 in JSON` notes that the showcase shows, and sint / fixed / sfixed read like int / uint (design decision D4) |
| 16 | Implicit presence | [#field-labels](https://protobuf.dev/programming-guides/proto3/#field-labels), [field presence](https://protobuf.dev/programming-guides/field_presence/) | E2E p3 KS › MSG Product (`name`) | covered | no pill |
| 17 | `optional` (explicit presence) | [#field-labels](https://protobuf.dev/programming-guides/proto3/#field-labels) | SC Docs › Messages and fields › Lists, maps, presence; E2E p3 KS (`subtitle`) | covered | `p:may be unset` |
| 18 | `repeated` | [#field-labels](https://protobuf.dev/programming-guides/proto3/#field-labels) | SC Docs › Lists, maps, presence; E2E p3 KS | covered | `t:list of string`, `t:list of \| l:Variant` with a block |
| 19 | Packed by default, `[packed = false]` | [#field-labels](https://protobuf.dev/programming-guides/proto3/#field-labels), [encoding](https://protobuf.dev/programming-guides/encoding/#packed) | E2E p3 KS (`ratings`) | missing | protoapi writes `packed: false`; nothing shows it (D6) |
| 20 | `map<K, V>` (string, integer and bool keys, message values) | [#maps](https://protobuf.dev/programming-guides/proto3/#maps) | SC Docs › Lists, maps, presence; E2E p3 KS (`labels`, `variants_by_id`, `price_by_flag`) | covered | `t:map of integer (64-bit) → \| l:Variant` with the value's fields as a block |
| 21 | Default values (zero values, first enum value) | [#default](https://protobuf.dev/programming-guides/proto3/#default), [#enum-default](https://protobuf.dev/programming-guides/proto3/#enum-default) | SC Docs › Enums › Enum with numbers; E2E p3 KS › ENUM State | partly | the showcase marks the zero value `p:Default`; the engine does not (`=_1 o:0 \| e:STATE_UNSPECIFIED`) |
| 22 | Field numbers | [#assigning](https://protobuf.dev/programming-guides/proto3/#assigning) | all field stories | covered | `#N` at the start of the row (engine token `o:`, the showcase writes `f:`, both are `note`) |
| 23 | Field number limits (1 to 536,870,911, not 19,000 to 19,999) | [#assigning](https://protobuf.dev/programming-guides/proto3/#assigning) | E2E p3 Problems › MSG Paint | engine: wrong | protoapi reports `invalid-number … field number 19500 is not allowed`; `convert.ts` drops it, the field reads as normal `=_1 o:#19500 \| n:internal` (G2) |
| 24 | Reserved numbers and names in a message | [#deleting](https://protobuf.dev/programming-guides/proto3/#deleting), [#reserved](https://protobuf.dev/programming-guides/proto3/#reserved) | SC Docs › Messages and fields › Reserved; E2E p3 KS › MSG Product | covered | `=_1 h:Reserved \| c:20 \| c:30 to 39 \| c:color \| c:size` (the showcase prefixes numbers with `#`, the engine does not) |
| 25 | `oneof` | [#oneof](https://protobuf.dev/programming-guides/proto3/#oneof) | SC Docs › Messages and fields › oneof; E2E p3 KS › MSG Product (`delivery`) | engine: wrong | §5.1 Choices puts `one of` on the owner's line with a switch; the engine shows each member as a separate field with a pill, `=_1 o:#14 \| n:download_url \| t:string \| p:one of delivery`, and the oneof's own name, comment and "or none" are lost (G10) |
| 26 | Enums and values | [#enum](https://protobuf.dev/programming-guides/proto3/#enum) | SC Docs › Enums; E2E p3 KS › ENUM State, ENUM Currency; Real › ENUM Status | covered | values with their numbers; a field of the enum type gets an `Allowed` line |
| 27 | First enum value must be zero | [#enum-default](https://protobuf.dev/programming-guides/proto3/#enum-default) | E2E p3 Problems › ENUM Color | engine: wrong | `invalid-definition … must be zero (RED = 1)` is dropped; `RED = 1` reads as a valid enum (G2) |
| 28 | `allow_alias` | [#enum-aliases](https://protobuf.dev/programming-guides/proto3/#enum-aliases) | E2E p3 KS › ENUM State | partly | `ACTIVE` and `LIVE` both read `o:2`; the option is a raw detail `h:allow_alias \| c:true` (D7) |
| 29 | Reserved enum values | [#reserved](https://protobuf.dev/programming-guides/proto3/#reserved) | SC Docs › Enums › Enum with numbers; E2E p3 KS › ENUM State | covered | `h:Reserved \| c:4 \| c:10 to 12 \| c:ARCHIVED` |
| 30 | Nested enums | [#nested](https://protobuf.dev/programming-guides/proto3/#nested) | E2E p3 KS › ENUM State | covered | entry `ENUM State`, subtitle `shop.v1.Product.State` |
| 31 | `deprecated` (field, enum value, rpc, message) | [#options](https://protobuf.dev/programming-guides/proto3/#options) | SC Docs › Calls › Deprecated rpc; SC Docs › Enums; SC + Docs › Deprecated message; E2E p3 KS (`legacy_rank`, `RETIRED`, `ListProducts`) | covered | struck name `N:` and `w:Deprecated` |
| 32 | Comments as documentation (leading, trailing) | [#adding-comments](https://protobuf.dev/programming-guides/proto3/#adding-comments) | E2E p3 KS (`id` trailing comment, every message) | covered | `q:` description lines; the detached file comment is kept in `files` and not shown, with the rest of the file level |
| 33 | `json_name` | [#json](https://protobuf.dev/programming-guides/proto3/#json), [JSON mapping](https://protobuf.dev/programming-guides/json/) | SC Docs › Behaviour, validation, JSON name; E2E p3 KS (`owner_email`) | partly | showcase: a note on the field line `o:JSON: petId`; engine: a detail line `h:JSON name \| c:ownerMail` |
| 34 | Well-known types (Timestamp, Duration, Any, Struct, Value, ListValue, wrappers, FieldMask, Empty) | [#any](https://protobuf.dev/programming-guides/proto3/#any), [reference](https://protobuf.dev/reference/protobuf/google.protobuf/) | SC Docs › Messages and fields › Well-known types, Message fields, Lists, maps, presence; E2E p3 WKT | engine: unsupported | the document cannot be loaded: `.proto: events.proto import "google/protobuf/any.proto" not found; …` (G1); the readings exist only in the showcase |
| 35 | Services and unary rpcs | [#services](https://protobuf.dev/programming-guides/proto3/#services) | SC Docs › Calls; E2E p3 KS › RPC GetProduct; Real | covered | `=_0 m:RPC \| n:Catalog.GetProduct`, Request and Returns expanded in place |
| 36 | Server, client and bidirectional streaming | [#services](https://protobuf.dev/programming-guides/proto3/#services) | SC Docs › Calls › Streaming calls; E2E p3 KS › RPC WatchProducts, UpdateStock, SyncStock | covered | `h:Returns \| t:a stream of \| l:ProductEvent` on the side that streams |
| 37 | Problems: duplicate number, reserved number reused, unknown option | [#assigning](https://protobuf.dev/programming-guides/proto3/#assigning), [#deleting](https://protobuf.dev/programming-guides/proto3/#deleting) | E2E p3 Problems › MSG Paint | engine: wrong | `duplicate-number`, `reserved-conflict`, `unknown-option` are reported by protoapi and dropped; `=_1 o:#1 \| n:name` and `=_1 o:#1 \| n:code` read as two valid fields (G2) |
| 38 | Declaration order of fields | [#simple](https://protobuf.dev/programming-guides/proto3/#simple) | E2E p3 KS › MSG Address, MSG Product | engine: wrong | `Address` reads `#2 postal_code, #3 country, #1 lines`; `Product` reads `#1 … #5, #14, #15, #16, #6 …` (G3) |

### Changes

Protobuf compatibility per [Updating a message type](https://protobuf.dev/programming-guides/proto3/#updating): wire-unsafe, wire-safe and conditionally safe (wire-compatible with possible data loss). The engine column is the api-smart-diff classification as recorded in E2E p3 Changes (the `source` of each case).

| # | Change | protobuf.dev | Engine | Line | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Field added (`gift_message = 19`) | wire-safe | non-breaking | `+n1 o:#19 \| n:gift_message` | covered |
| 2 | Field removed, number not reserved (`coupon = 7`) | safe only if the number is reserved; reuse corrupts data | breaking, "without reserving the number" | `-b1 o:#7 \| n:coupon \| t:string`, without the showcase's `o:number 7 not reserved` note | partly |
| 3 | Field removed and reserved (`color = 8`) | wire-safe | risky | `-r1 o:#8 \| n:color`, `~n1 h:Reserved \| +c:8 \| c:30 \| +c:color` | covered |
| 4 | Field renumbered (`priority` 10 → 18) | wire-unsafe | breaking (removed 10) + non-breaking (added 18) | only `-b1 o:#10 \| n:priority`; number 18 appears nowhere in the change, and the added rpc `SearchOrders` reads `+_2 o:#10 \| n:priority` | engine: wrong (G4) |
| 5 | Field renamed, same number (`customer` → `customer_id`) | wire-safe; JSON and generated code break | breaking | `>b1 o:#2 \| -n:customer \| +n:customer_id`; the showcase case "Renamed, same number" says risky | covered (severity differs from the showcase) |
| 6 | int32 → int64 (`total_cents`, `Line.quantity`) | conditionally safe (truncation) | breaking | `~b1 o:#3 \| n:total_cents \| -t:integer (32-bit) \| +t:integer (64-bit)`; showcase "Type replaced" says risky | covered (stricter than the docs) |
| 7 | string → int32 (`code`) | wire-unsafe | breaking | `~b1 o:#4 \| n:code \| -t:string \| +t:integer (32-bit)` | covered |
| 8 | sint32 → int32 (`balance`) | incompatible (zigzag) | breaking | `=_1 o:#5 \| n:balance \| t:integer (32-bit)`: the line says nothing changed, both types have the same words | engine: wrong (G5) |
| 9 | Implicit → `optional` (`nickname`) | wire-compatible, generated API changes | risky | `~r1 o:#6 \| n:nickname \| t:string \| +p:may be unset` | covered |
| 10 | `optional` → implicit | wire-compatible, unset and zero become the same | risky | SC + Changes › Presence removed; E2E e23 Changes (`email`) `~r1 … \| -p:may be unset` | covered |
| 11 | string → repeated string (`tag`) | compatible for string, bytes, messages | breaking | `~b1 o:#9 \| n:tag \| +t:list of \| t:string` | covered (stricter than the docs) |
| 12 | Map value type (`counters`) and key type (`labels`) | wire-unsafe | breaking | `~u1 o:#11 \| n:counters \| -t:map<string, int32> \| +t:map of string → string`: the before side is raw protobuf text and the line severity is `u` while the change is breaking | engine: wrong (G6) |
| 13 | oneof member added (`wallet_id`) and removed (`voucher`) | add is safe, "be careful" ([#backward](https://protobuf.dev/programming-guides/proto3/#backward)); remove follows field removal | non-breaking / breaking | `+n1 o:#23 \| n:wallet_id \| … \| p:one of payment`, `-b1 o:#22 …`; SC + Changes › oneof member added and removed shows the switch with marks | partly (G10) |
| 14 | Existing field moved into an existing oneof (`comment`) | wire-unsafe (into a new oneof would be safe) | breaking | `~b1 o:#17 \| n:comment \| t:string \| +p:one of payment` | covered |
| 15 | `json_name` added | binary safe, JSON breaks | breaking | `+b2 h:JSON name \| c:emailAddress` | covered |
| 16 | Custom field option changed (`(sensitive)` true → false) | depends on the option | unclassified | no line | engine: unsupported (G8) |
| 17 | Field deprecated | safe | deprecated | `~d1 o:#16 \| n:legacy_ref \| … \| +w:Deprecated` | covered |
| 18 | Enum value added (`CANCELLED = 5`) | wire-safe (open enum) | risky | `+r1 o:5 \| e:CANCELLED` | covered (stricter than the docs) |
| 19 | Enum value removed and reserved (`RETURNED = 4`) | safe when reserved | risky | `-r1 o:4 \| e:RETURNED`, `+n1 h:Reserved \| c:4 \| c:RETURNED` | covered |
| 20 | Enum value renamed, zero value renamed | wire-safe, JSON breaks | breaking | `>b1 o:0 \| -e:UNKNOWN \| +e:STATUS_UNSPECIFIED`, `>b1 o:2 \| -e:PAID \| +e:SETTLED` | covered |
| 21 | Enum value renumbered (`OPEN` 1 → 6) | wire-unsafe | breaking (removed 1) + risky (added 6) | only `-b1 o:1 \| e:OPEN`; 6 appears nowhere; SC + Changes › Enum value renumbered shows the reading | engine: wrong (G4) |
| 22 | Alias added with `allow_alias` (`DISPATCHED = 3`) | safe | non-breaking, option annotation | `+n1 o:3 \| e:DISPATCHED`, `+a1 h:allow_alias \| c:true` | covered |
| 23 | Request type replaced (`GetOrder`) | depends on the two messages | risky | `~r0 h:Type \| -l:GetOrderRequest \| +l:OrderLookup` under the REQUEST bar; showcase "Request type replaced" says breaking | covered (severity differs from the showcase) |
| 24 | Streaming changed: response (`ListOrders`), request (`ImportOrders`, `Export`) | breaking for callers | breaking | `~b1 h:Returns \| +t:a stream of …`, `~b1 h:Request \| -t:a stream of …` | covered |
| 25 | rpc added (`CancelOrder`) or removed | adding safe, removing breaks callers | non-breaking / breaking | the entry is right, but its messages are the merged document: the removed `FindOrder` shows `-_2 o:#19 \| n:gift_message` (added later) and the added `SearchOrders` shows `+_2 o:#7 \| n:coupon` (removed) | engine: wrong (G4) |
| 26 | rpc renamed (`FindOrder` → `SearchOrders`) | breaks callers (the method path changes) | removed + added | two entries; the showcase "rpc added, removed, renamed" pairs them as `>b0` | partly |
| 27 | `idempotency_level` added | safe | non-breaking | `+n1 h:Safe to retry \| c:NO_SIDE_EFFECTS` | covered |
| 28 | Message added (`OrderLookup`) | safe | non-breaking | `+n0 l:OrderLookup` | covered |
| 29 | Package changed | breaks every fully qualified name | not exercised (every entry would be removed and added) | SC Changes › Calls and messages › Package changed only | partly |

## proto2

Only what differs from proto3; messages, enums, maps, oneof, services, comments, json_name, deprecated and reserved read as in the proto3 tables (E2E p2 KS).

### Documentation

| # | Construct | protobuf.dev | Stories | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| 1 | `syntax = "proto2"` | [#simple](https://protobuf.dev/programming-guides/proto2/#simple) | none | missing | as proto3 #1 |
| 2 | `required` | [#field-labels](https://protobuf.dev/programming-guides/proto2/#field-labels) | SC + Docs › proto2 labels and defaults; E2E p2 KS › MSG Book (`isbn`), MSG Review | covered | `=_1 o:#1 \| n:isbn \| t:string \| P:Required` (wire-level and annotation-level required read the same: D2) |
| 3 | `optional` | [#field-labels](https://protobuf.dev/programming-guides/proto2/#field-labels) | SC + Docs › proto2 labels and defaults; E2E p2 KS | covered | every singular field reads `p:may be unset`, because every proto2 singular field has presence |
| 4 | `repeated`, expanded by default, `[packed = true]` | [#field-labels](https://protobuf.dev/programming-guides/proto2/#field-labels) | E2E p2 KS (`chapter_pages`, `ratings`) | missing | both read `t:list of integer (32-bit)`; protoapi writes `packed: false` on the expanded one (D6) |
| 5 | `[default = …]` | [#explicit-default](https://protobuf.dev/programming-guides/proto2/#explicit-default) | SC + Docs › proto2 labels and defaults; E2E p2 KS › MSG Book, MSG Review, MSG Shelf | partly | `=_2 h:Default \| c:Untitled`, `c:PAPERBACK`, `c:-1.5` read well; bytes read as base64 `c:iVBORw==` (written `"\x89PNG"`) and the uint64 maximum reads as a quoted string `c:"18446744073709551615"` (§5.1 Quotes) (G13) |
| 6 | Closed enums (unknown values go to unknown fields; first value need not be zero) | [#enum](https://protobuf.dev/programming-guides/proto2/#enum) | E2E p2 KS › ENUM Format | missing | `closed: true` in the document, nothing in the lines (D5) |
| 7 | Groups | [#groups](https://protobuf.dev/programming-guides/proto2/#groups) | E2E p2 KS › MSG Book (`dimensions`, `review`), MSG Dimensions | partly | read as a message field `=_1 o:#15 \| n:dimensions \| l:Dimensions` plus an entry for the group's type; the field name is the lower-cased group name, `delimited: true` is not shown (D8) |
| 8 | Extension ranges (`extensions 100 to 199;`, `to max`) | [#defining-ranges](https://protobuf.dev/programming-guides/proto2/#defining-ranges) | E2E p2 KS › MSG Record, MSG Book | engine: unsupported | `extensions: [[100, 199], [1000, 536870911]]` in the document; the message shows only its fields (D9 for the reading) |
| 9 | `extend` of another file's message | [#extensions](https://protobuf.dev/programming-guides/proto2/#extensions) | E2E p2 KS › EXT library_code, shelf_marks, book | engine: unsupported | `=_0 l:book \| t:extension`; extendee `library.base.Record`, number 102 and the type `Book` are in the document and not shown (G9) |
| 10 | Nested extensions | [#nested-exts](https://protobuf.dev/programming-guides/proto2/#nested-exts) | E2E p2 KS › EXT shelf | engine: unsupported | as #9; only the subtitle `library.v1.Shelf.shelf` says where it is declared |
| 11 | `import weak` | [#importing](https://protobuf.dev/programming-guides/proto2/#importing) | E2E p2 KS (`tracing.proto`) | partly | resolves; `importFlags: weak` not shown (with the rest of the file level) |
| 12 | Custom options with proto2 labels and defaults | [#customoptions](https://protobuf.dev/programming-guides/proto2/#customoptions) | E2E p2 KS › MSG Book (`pages`, `authors`) | partly | the message option reads `h:library.options.schema_version \| c:3`; the field options `(unit) = "pages"` and the repeated `(aliases)` are dropped (G8) |
| 13 | JSON mapping best effort (`json_format = LEGACY_BEST_EFFORT`, implied by proto2) | [features](https://protobuf.dev/editions/features/#json_format) | E2E p2 KS | missing | `jsonFormat: LEGACY_BEST_EFFORT` on every proto2 message, not shown (D10) |
| 14 | No UTF-8 validation of strings (implied by proto2) | [features](https://protobuf.dev/editions/features/#utf8_validation) | E2E p2 KS | missing | `utf8Validation: false` on every proto2 string, not shown (D10) |
| 15 | Mixed proto2 / proto3 imports | [#proto3](https://protobuf.dev/programming-guides/proto2/#proto3) | E2E e23 KS (proto2 and proto3 files imported by an editions file) | covered | `LegacyProfile` keeps `P:Required` and `Default 18`, `Preferences.locale` keeps implicit presence |
| 16 | Proto2 services and streaming | [#services](https://protobuf.dev/programming-guides/proto2/#services) | E2E p2 KS › RPC GetBook, RPC Scan | covered | as proto3 |
| 17 | Enum with a non-zero first value as the default | [#enum-default](https://protobuf.dev/programming-guides/proto2/#enum-default) | E2E p2 KS › ENUM Format | covered | values read `o:1 \| e:HARDCOVER`, …; the default is not marked, as in proto3 #21 |
| 18 | `allow_alias` in a closed enum | [#enum-aliases](https://protobuf.dev/programming-guides/proto2/#enum-aliases) | E2E p2 KS › ENUM Format | covered | as proto3 #28 (raw option detail) |

### Changes

| # | Change | protobuf.dev | Engine | Line | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | optional → required (`name`), required → optional (`quantity`) | "Required is forever": "nearly impossible to safely change a field from required to optional" | breaking, breaking | both fields folded as unchanged: `#_1 o:#2 \| n:name \| t:string \| P:Required`, `#_1 o:#3 \| n:quantity \| … \| p:may be unset`; SC + Changes › Wire-required label added and removed shows the reading | engine: wrong (G7) |
| 2 | Default changed (`unit` PIECE → BOX), removed (`min_stock`), added (`location`) | not a wire change; readers of unset fields see another value | breaking | `~b2 h:Default \| -c:PIECE \| +c:BOX`, `-b2 h:Default \| c:10`, `+b2 h:Default \| c:main` | covered |
| 3 | Expanded → packed (`bins`) | safe: "parsers for packable fields will always accept both formats" | annotation | no visible change: `=_1 o:#6 \| n:bins \| t:list of integer (32-bit)` | missing (D6) |
| 4 | repeated → optional string (`barcodes`) | compatible for strings | breaking | `~b1 o:#8 \| n:barcodes \| -t:repeated string \| +t:string`: the before side is raw protobuf text, not `list of string` | partly (G6) |
| 5 | Field added inside a group (`Size.depth`) | safe | non-breaking | `+n2 o:#13 \| n:depth` inside `size` | covered |
| 6 | Value added to a closed enum (`CRATE`) | old readers keep it as an unknown field | risky | `+r1 o:4 \| e:CRATE` | covered |
| 7 | Extension range shrunk (100–199 → 100–149) | "not safe to … decrease the end field number to move or shrink an extension range" | risky | MSG Record shows no change line | engine: unsupported (G8) |
| 8 | Extension removed (`warehouse`) and added (`site`) | removal follows field removal | risky / non-breaking | `-r0 l:warehouse \| t:extension`, `+n0 l:site \| t:extension`: no number, type or extendee | covered |
| 9 | Field deprecated (`updated_ms`) | safe | deprecated | `~d1 … \| +w:Deprecated` | covered |

## Editions 2023

Editions replace labels with features ([overview, grammar changes](https://protobuf.dev/editions/overview/#syntax)). protoapi resolves every feature to the field / enum / message it applies to (presence, `packed: false`, `delimited`, `utf8Validation: false`, `closed`, `jsonFormat`), so the engine reads presence correctly in all three spellings; the other features are in the document and not shown.

### Documentation

| # | Construct | protobuf.dev | Stories | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| 1 | `edition = "2023"` | [#syntax](https://protobuf.dev/editions/overview/#syntax) | none | missing | `files.accounts.proto.syntax: "2023"`, not shown |
| 2 | `features.field_presence` LEGACY_REQUIRED / EXPLICIT (default) / IMPLICIT | [field_presence](https://protobuf.dev/editions/features/#field_presence) | SC + Docs › Editions: presence from features; E2E e23 KS › MSG Account | covered | `P:Required`, `p:may be unset`, nothing |
| 3 | File-level features (`option features.utf8_validation = NONE;`) | [#scoping](https://protobuf.dev/editions/overview/#scoping) | E2E e23 KS, E2E e23 File | partly | the effect reaches every field (in changes, every field of `Settings` changes); the file option itself is not shown |
| 4 | `[default = …]` in editions | [#explicit-default](https://protobuf.dev/programming-guides/editions/#explicit-default) | E2E e23 KS (`greeting`) | covered | `=_2 h:Default \| c:hello` |
| 5 | `features.enum_type` OPEN / CLOSED | [enum_type](https://protobuf.dev/editions/features/#enum_type) | E2E e23 KS › ENUM Tier, ENUM Role | missing | `closed: true` on Tier, nothing in the lines (D5) |
| 6 | `features.repeated_field_encoding` PACKED / EXPANDED | [repeated_field_encoding](https://protobuf.dev/editions/features/#repeated_field_encoding) | E2E e23 KS (`scores`, `legacy_scores`) | missing | both read `t:list of integer (32-bit)` (D6) |
| 7 | `features.utf8_validation` | [utf8_validation](https://protobuf.dev/editions/features/#utf8_validation) | E2E e23 KS (`checked_name` VERIFY in a NONE file) | missing | `utf8Validation: false` on the others, nothing shown (D10) |
| 8 | `features.message_encoding = DELIMITED` | [message_encoding](https://protobuf.dev/editions/features/#message_encoding) | E2E e23 KS (`address`) | missing | `delimited: true`, nothing shown (D8) |
| 9 | `features.json_format = LEGACY_BEST_EFFORT` | [json_format](https://protobuf.dev/editions/features/#json_format) | E2E e23 KS › MSG Snapshot | missing | `jsonFormat`, nothing shown (D10) |
| 10 | Reserved names as identifiers (`reserved old_name;`) | [#syntax](https://protobuf.dev/editions/overview/#syntax) | E2E e23 KS › MSG Account, ENUM Role | covered | `h:Reserved \| c:20 to 25 \| c:legacy_flag \| c:old_name` |
| 11 | Importing proto2 and proto3 files | [#proto2](https://protobuf.dev/programming-guides/editions/#proto2) | E2E e23 KS › MSG Account (`legacy`, `preferences`) | covered | each keeps its own semantics |
| 12 | Closed enum with a non-zero first value | [#enum-default](https://protobuf.dev/programming-guides/editions/#enum-default) | E2E e23 KS › ENUM Tier | covered | reads as a normal enum (closedness: #5) |
| 13 | Language features (`features.(pb.cpp).string_type`, `(pb.java)`, `(pb.go)`) | [language-specific features](https://protobuf.dev/editions/features/#string_type) | E2E e24 KS (`description`) | missing | field option, not shown (D10) |
| 14 | `features.(pb.cpp).legacy_closed_enum` and other feature options on enums and values | [legacy_closed_enum](https://protobuf.dev/editions/features/#legacy_closed_enum) | not exercised | partly | not in the E2E documents; would be dropped with every other option (G8) |

### Changes

| # | Change | protobuf.dev | Engine | Line | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | LEGACY_REQUIRED → EXPLICIT (`id`), EXPLICIT → LEGACY_REQUIRED (`name`) | as proto2 required | breaking, breaking | both folded as unchanged: `#_1 o:#1 \| n:id \| t:string \| p:may be unset`, `#_1 o:#2 \| n:name \| t:string \| P:Required` | engine: wrong (G7) |
| 2 | IMPLICIT → EXPLICIT (`age`), EXPLICIT → IMPLICIT (`email`) | wire-compatible | risky | `~r1 … \| +p:may be unset`, `~r1 … \| -p:may be unset` | covered |
| 3 | Default changed (`motto`) | as proto2 | breaking | `~b2 h:Default \| -c:hi \| +c:hello` | covered |
| 4 | PACKED → EXPANDED (`scores`) | safe | annotation | no visible change | missing (D6) |
| 5 | utf8_validation VERIFY → NONE (`bio`) | readers stop rejecting invalid UTF-8 | risky | no visible change | missing (D10) |
| 6 | LENGTH_PREFIXED → DELIMITED (`home`) | wire-unsafe (another wire type) | breaking | no visible change (folded as unchanged) | missing (D8) |
| 7 | enum_type OPEN → CLOSED (`Level`), CLOSED → OPEN with a new zero value (`Kind`) | changes how unknown values are kept | risky / non-breaking | Level: nothing; Kind: only the new value `+r1 o:0 \| e:KIND_UNSPECIFIED` and the field's default `-b2 h:Default \| c:KIND_PERSON` | missing (D5) |
| 8 | json_format ALLOW → LEGACY_BEST_EFFORT (`Export`) | JSON only | risky | no visible change | missing (D10) |
| 9 | Reserved name added | safe | non-breaking | `~n1 h:Reserved \| +c:legacy_name \| c:old_name` | covered |
| 10 | File-level `features.field_presence = IMPLICIT` added | changes every field of the file | risky per field | E2E e23 File: `~r1 o:#1 \| n:theme \| t:string \| -p:may be unset` for each field; the one line that changed (the file option) is not shown | partly |

## Editions 2024

Edition 2024 adds symbol visibility (`export`, `local`, `features.default_symbol_visibility`), `import option`, naming-style enforcement, and removes `import weak` and `ctype` ([overview](https://protobuf.dev/editions/overview/#syntax), [features](https://protobuf.dev/editions/features/#symbol-vis)). protoapi stores the visibility keyword as `options.visibility`.

### Documentation

| # | Construct | protobuf.dev | Stories | Status | Evidence |
| --- | --- | --- | --- | --- | --- |
| 1 | `edition = "2024"` | [#syntax](https://protobuf.dev/editions/overview/#syntax) | none | missing | as editions 2023 #1 |
| 2 | `export` / `local` on messages and enums (top-level and nested) | [symbol visibility](https://protobuf.dev/editions/features/#symbol-vis) | E2E e24 KS › MSG Duration, Cache, Visible, Video, Thumbnail, ENUM Codec | partly | a raw detail with a quoted value `=_1 h:visibility \| c:"export"` (§5.1 Quotes, G11); the visibility a type gets from the default (`Holder.Hidden`, local under EXPORT_TOP_LEVEL) is not shown (D11) |
| 3 | `features.default_symbol_visibility` | [symbol visibility](https://protobuf.dev/editions/features/#symbol-vis) | E2E e24 KS (`LOCAL_ALL` in `media.proto`) | missing | file option, not shown |
| 4 | `import option` | [#syntax](https://protobuf.dev/editions/overview/#syntax) | E2E e24 KS (`annotations.proto`) | partly | the options resolve (`h:media.annotations.owner_team \| c:"video-platform"`); `importFlags: option` is not shown |
| 5 | `features.enforce_naming_style` (STYLE2024 default) | [enforce_naming](https://protobuf.dev/editions/features/#enforce_naming) | E2E e24 KS (all names follow the style) | missing | not visible; a violation would be an `invalid-definition` issue, dropped like every non-fatal issue (G2) |
| 6 | `features.(pb.cpp).string_type` (replaces `ctype`) | [string_type](https://protobuf.dev/editions/features/#string_type) | E2E e24 KS (`description`), E2E e24 Changes | missing | field option, dropped (D10) |
| 7 | Removed syntax (`import weak`, `ctype`) | [#syntax](https://protobuf.dev/editions/overview/#syntax) | not exercised | partly | protoapi reports these as definition issues; `convert.ts` drops them (G2) |

### Changes

| # | Change | protobuf.dev | Engine | Line | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | `export` → `local` (`Album`) | importers stop compiling | risky | `~r1 h:visibility \| -c:export \| +c:"local"` (unquoted before, quoted after: G11) | partly |
| 2 | `local` → `export` (`Draft`) | safe | non-breaking | `~n1 h:visibility \| -c:local \| +c:"export"` | partly |
| 3 | `export` dropped under a `LOCAL_ALL` file default (`Genre`) | the enum becomes local | risky, "from export to local" | `-r1 h:visibility \| c:"export"`: the line says the keyword went away, not that the enum is now local | partly |
| 4 | `features.default_symbol_visibility` added at file level | changes every type without a keyword | (through the types) | no line | missing |
| 5 | `features.(pb.cpp).string_type` STRING → CORD (`Track.title`) | no wire or JSON effect | risky | no visible change | missing (D10) |

## Showcase cases added

`stories/fixtures/protobuf.json`, group `Coverage additions`, regenerated with `node stories/scripts/gen-stories.mjs --only protobuf`.

| View | Case | Construct | Reading taken from |
| --- | --- | --- | --- |
| Documentation | Every scalar type | the 15 scalar types | the engine words (`PROTO_WORD`) and the existing `string in JSON` / `base64 in JSON` notes |
| Documentation | proto2 labels and defaults | `required`, `optional`, `[default = …]` | §5.1 Required; §5.1 Details (Default); "optional reads as may be unset" (SC Lists, maps, presence) |
| Documentation | Editions: presence from features | `features.field_presence` | the same three readings, as the engine produces them |
| Documentation | Deprecated message | `option deprecated = true` on a message | §5.1 Deprecated |
| Changes | Wire-required label added and removed | proto2 `required`, editions LEGACY_REQUIRED | §5.1 Required ("a change to required marks both") |
| Changes | Presence removed | `optional` dropped | the mirror of "Moved into a oneof, presence added" |
| Changes | Default value changed, added, removed | `[default = …]` | §5.1 Token marks on the Default detail |
| Changes | Enum value renumbered | enum value number | the field "Number changed" case |
| Changes | oneof member added and removed | oneof | §5.1 Choices (marks on options, the first changed option chosen) |
| Changes | Request starts streaming | client streaming | SC Changes › Streaming changed, on the request side |

## Needs a design decision

Constructs §5.1 and §5.5 do not say how to read. A proposed reading for each; none of them is in the showcase.

| # | Construct | Proposed reading |
| --- | --- | --- |
| D1 | The file level: `syntax` / `edition`, `package`, imports with `public` / `weak` / `option`, file options, file-level features, the detached file comment | a file header entry (or a heading line per file in the outline): `=_0 l:shop.proto \| t:proto3 \| c:shop.v1`, then `h:Imports \| c:forward.proto \| c:common.proto \| p:public`, `h:Options \| …`, `h:Features \| …`; in changes a file-level feature line carries the change and the fields it affects get the inherited tint ("Changed with its file") |
| D2 | Wire-level `required` (proto2, LEGACY_REQUIRED) next to annotation-level Required (`field_behavior`) | keep `P:Required` for both, and add a hint on wire-level ones (`o:on the wire`), because only the wire-level one makes old parsers reject messages |
| D3 | Custom options on fields, enum values, oneofs, services and methods | a detail per option labelled as written in source, `(sensitive)` (short name in parentheses, the full name in a tooltip), value without quotes per §5.1 Quotes; options lifted into keywords (field_behavior, validation) keep their pills |
| D4 | sint / fixed / sfixed encodings | keep the words and add the encoding as a note, `t:integer (32-bit) \| o:zigzag` / `o:fixed width`, so a change between int32 and sint32 is visible (G5) |
| D5 | Closed vs open enums (proto2, `features.enum_type`) | a muted pill on the enum and on fields of its type: `p:closed` (open is the proto3 / editions default and says nothing); `legacy_closed_enum` the same |
| D6 | Packed / expanded encoding of repeated numbers | say nothing for the default of the file's syntax; a muted note `o:expanded` (proto3 / editions) or `o:packed` (proto2) otherwise |
| D7 | `allow_alias` and alias values | no option line; an alias value reads `o:2 \| e:LIVE \| o:alias of ACTIVE` |
| D8 | Groups and `message_encoding = DELIMITED` | the group's field reads as a message field with a note `o:group` (proto2) / `o:delimited` (editions); the group's type is the field's block, with no separate entry needed |
| D9 | Extension ranges, `extend` and extension fields | under the message, `h:Extensions \| c:100 to 199 \| c:1000 to max`; an extension entry reads like a field, `=_0 o:#102 \| n:book \| l:Book \| o:extends Record` |
| D10 | UTF-8 validation, JSON format and language features (`string_type`, `java`, `go`) | not on the field line (they do not change what a field is); a `Features` detail under the field / message / enum listing only values that differ from the edition default, so changes to them have a line to mark |
| D11 | Effective symbol visibility (edition 2024) | a muted pill only when a type is not importable: `p:local` (from the keyword or from `default_symbol_visibility`); in changes the pill appears or goes, so "export dropped under LOCAL_ALL" reads as `+p:local` |
| D12 | The enum zero value as the default | the showcase marks it `p:Default`; decide whether the engine should do the same for open enums (proto3 / editions) and mark the first value of closed enums |

## Engine gaps

Found with the E2E documents above. Nothing under `src/**` was changed.

| # | Gap | Where | Observed |
| --- | --- | --- | --- |
| G1 | Well-known types (and googleapis, protovalidate) cannot be loaded | `src/worker/convert.ts`: `import('protoapi/core')`; `protoapi/core` keeps only `descriptor.proto` and the language feature files, and `missing-import` is in `FATAL` | E2E p3 WKT: `.proto: events.proto import "google/protobuf/any.proto" not found; events.proto import "google/protobuf/duration.proto" not found; …; events.proto unresolved type: google is defined in a file, which is not imported` (×12). `import "google/api/annotations.proto"` fails the same way, so the showcase's HTTP mapping and field_behavior readings cannot be reproduced end to end. The full `protoapi` entry resolves all of them (checked with `buildFromProto` from `protoapi`: no issues) |
| G2 | Non-fatal issues are thrown away; fatal ones reject the whole document | `src/worker/convert.ts` (`issues.filter((i) => FATAL.has(i.code))`, the rest dropped) | E2E p3 Problems: protoapi reports `duplicate-number`, `reserved-conflict`, `unknown-option`, `invalid-number`, `invalid-definition (first value of open enum must be zero)`; every line reads as valid. §5.5 wants an unresolved import as a problem chip; it rejects the document instead |
| G3 | Declaration order of fields is lost | `src/core/slice.ts` `sliceDocument` → `visit`: small members are copied into `copy` at once, larger ones are queued and attached later, so object keys are re-ordered (affects every format) | E2E p3 KS › MSG Address: `#2 postal_code`, `#3 country`, `#1 lines`; MSG Product: `#14 #15 #16` before `#6` |
| G4 | Renumbered fields and enum values show only the removal; whole added / removed entries show the merged document | `src/lines/adapters/from-rows.ts` over the merged document (the `number` of a kept key is the before value; content of an added / removed entry is not restricted to its side) | E2E p3 Changes › MSG Order: `-b1 o:#10 \| n:priority` and no `#18`; ENUM Status: `-b1 o:1 \| e:OPEN` and no `6`; RPC SearchOrders (added): `+_2 o:#10 \| n:priority`, `+_2 o:#7 \| n:coupon`; RPC FindOrder (removed): `-_2 o:#19 \| n:gift_message`, `-_2 o:#23 \| n:wallet_id` |
| G5 | Distinct scalar types read the same, so their changes are invisible | `PROTO_WORD` in `src/lines/adapters/from-rows.ts` (int32 / sint32 / sfixed32 → `integer (32-bit)`, uint32 / fixed32 → `integer (32-bit, unsigned)`, …) | E2E p3 Changes › MSG Order: `=_1 o:#5 \| n:balance \| t:integer (32-bit)` while the change is "breaking · type … from `sint32` to `int32`" |
| G6 | Map and repeated type changes print raw protobuf text on the before side, map lines get severity `u` | `src/lines/adapters/from-rows.ts` (replaced `type` value of a map / repeated field) | `~u1 o:#11 \| n:counters \| -t:map<string, int32> \| +t:map of string → string` (classified breaking); proto2: `~b1 o:#8 \| n:barcodes \| -t:repeated string \| +t:string` |
| G7 | Wire-required label changes are classified and not drawn | `src/formats/protoapi.ts` `flagsOf` gives `optional` and `required` the same pointer `presence`; a replaced `presence` value produces no token marks in `from-rows.ts` | E2E p2 Changes › MSG Item: `#_1 o:#2 \| n:name \| t:string \| P:Required` inside a fold, while the source says "breaking · [Added] required label to field `name`"; the same for `quantity` and for editions `id` / `name` (E2E e23 Changes) |
| G8 | Options and resolved features are not read | `src/formats/protoapi.ts` `read` / `entry`: no use of field `options`, `packed`, `delimited`, `utf8Validation`, enum `closed`, value `options`, `oneofs`, message `extensions`, `jsonFormat`, service `options` / `description` | changes classified but with no line: `(sensitive)` true → false (unclassified), `packed` (annotation), `delimited` (breaking), `utf8_validation` (risky), `enum_type` (risky), `json_format` (risky), extension range shrink (risky), `string_type` (risky) |
| G9 | Extension entries are empty | `src/formats/protoapi.ts` `entry`: `declChildren` looks for `properties` / `values`, an extension is a field | `=_0 l:book \| t:extension` for `extend library.base.Record { optional Book book = 102; }` |
| G10 | oneof reads as one pill per member instead of a choice | `src/formats/protoapi.ts` `flagsOf` (`oneof <name>` flag) and `from-rows.ts` (pill) | `=_1 o:#14 \| n:download_url \| t:string \| p:one of delivery`, members not grouped, no switch, no oneof comment |
| G11 | Option values are quoted, and quoted on one side of a change only | `src/formats/protoapi.ts` `entry` options section `fmt(v.options[k])` | `h:visibility \| c:"export"`; in changes `-c:export \| +c:"local"` |
| G12 | Readings the showcase has and the engine does not | `src/lines/adapters/from-rows.ts`, `src/formats/protoapi.ts` | zero value `p:Default`; `o:string in JSON` on 64-bit integers; `o:base64 in JSON` on bytes; `x:yes, no side effects` for idempotency; `o:number 7 not reserved` on a removal; renamed rpc pairs |
| G13 | Default literals | protoapi canonical values shown as is | bytes `[default = "\x89PNG"]` reads `c:iVBORw==`; uint64 `[default = 18446744073709551615]` reads as the quoted string `c:"18446744073709551615"` |
| G14 | Severities stricter than (or different from) protobuf.dev and the showcase | api-smart-diff 2.0.2 protoapi rules (dependency) | breaking for int32 → int64 and singular → repeated string (docs: conditionally compatible); breaking for a rename with the same number (showcase: risky); risky for a replaced request type (showcase: breaking); risky for a value added to an open enum (docs: wire-safe). Not necessarily wrong, but the showcase and the engine disagree |
