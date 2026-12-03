# GraphQL coverage in Storybook

This page audits how the Storybook covers the GraphQL type system of the [October 2021](https://spec.graphql.org/October2021/) and [September 2025](https://spec.graphql.org/September2025/) editions of the specification, construct by construct, against the reading rules of [05-line-design §5.1](../../../api-viewer/docs/architecture/05-line-design.md). The June 2018 edition is not audited separately: its type system is a strict subset of October 2021 (no schema description, no interfaces implementing interfaces, no `repeatable`, no `@specifiedBy`), so the 2021 documents cover it.

Two kinds of stories are compared. The hand-written **showcase** (`stories/fixtures/graphql.json`) says how a construct should read. The **e2e** documents (`test/e2e/specs/graphql/<edition>/…`) go through the real engine (SDL → `graphql` `buildSchema` → `gqlapi` GraphApi → `api-smart-diff` → slice → rows → `src/lines/adapters/from-rows.ts`), so they show what the viewer really shows. Every engine finding below quotes the e2e document and the DSL the engine produced.

## Summary

| Edition | Constructs | covered | partly | missing | engine: unsupported | engine: wrong |
| --- | --- | --- | --- | --- | --- | --- |
| October 2021, documentation | 44 | 15 | 14 | 0 | 10 | 5 |
| October 2021, changes | 31 | 18 | 2 | 0 | 3 | 8 |
| September 2025 additions | 10 | 4 | 3 | 0 | 2 | 1 |
| Total | 85 | 37 | 19 | 0 | 15 | 14 |

The second-to-last column counts constructs the engine drops (nothing is shown); the last counts constructs it shows in a way that contradicts §5.1, the showcase or the specification. Constructs that are not part of what a type-system viewer renders (executable descriptions, schema coordinates, introspection flags) are listed as `n/a` and not counted.

The most important findings:

1. **Field arguments render as option A in the e2e output.** `from-rows.ts` does produce the signature (`a:` tokens after the field name) and the `C:Arguments` / `C:Returns` captions, exactly like the showcase case "Field with arguments" and `Components/Signature and captions`. Four defects remain; see [Field arguments in the e2e output](#field-arguments-in-the-e2e-output).
2. **`@oneOf` input objects are not recognised.** gqlapi stores `@oneOf` only as a directive usage on the input type, and the adapter ignores type-level directives, so a `@oneOf` input reads as a plain input with all its fields, and the breaking change "input becomes `@oneOf`" shows no line at all.
3. **The order of fields, arguments and enum values is not the source order** in any entry: `src/core/slice.ts` copies small members at once and queues larger ones, so key insertion order changes. This affects every format, not only GraphQL.
4. **Whole added or removed entries show members of the other version** (an added type lists arguments that were removed, a removed root field lists arguments that were added).
5. **Directive usages leak diff meta into the text** when one of their arguments changes: `@tag(name: "internal", note: "not public", $diff: {"note":{"action":"add","type":"annotation"}})`.
6. **Schema-level and type-level data is dropped**: custom root type names, root type descriptions and directives, the schema description and directives, directive usages on types (`OBJECT`, `INTERFACE`, `UNION`, `ENUM`, `INPUT_OBJECT`, `SCALAR`), `implementedBy` of interfaces and `repeatable` of directive definitions are all in the GraphApi document but never reach a line.

## Stories referred to

| Short name | Storybook title | Source |
| --- | --- | --- |
| SC-D *group / case* | `GraphQL/Documentation/<group>/<case>` | `stories/fixtures/graphql.json`, `parts[0].docs` |
| SC-C *group / case* | `GraphQL/Changes/<group>/<case>` | `stories/fixtures/graphql.json`, `parts[0].changes` |
| K21 *entry* | `E2E/GraphQL/2021-10/Kitchen sink/Documentation` | `test/e2e/specs/graphql/2021-10/kitchen-sink/after/schema.graphql` |
| P21 *entry* | `E2E/GraphQL/2021-10/Before and after/Changes` (and `/Documentation`) | `test/e2e/specs/graphql/2021-10/before-after/{before,after}/schema.graphql` |
| K25 *entry* | `E2E/GraphQL/2025-09/Kitchen sink/Documentation` | `test/e2e/specs/graphql/2025-09/kitchen-sink/after/schema.graphql` |
| P25 *entry* | `E2E/GraphQL/2025-09/Before and after/Changes` (and `/Documentation`) | `test/e2e/specs/graphql/2025-09/before-after/{before,after}/schema.graphql` |
| CMP | `Components/Signature and captions` | `stories/components/10-signature.stories.ts` |
| REAL | `Real documents/GraphQL/…` | `docs/.vitepress/examples/examples.ts` (library SDL, 30 recursive types) |

`stories/fixtures/edge-cases.json` has no GraphQL cases. The group `Coverage additions` in SC-D and SC-C was added by this audit.

## October 2021: documentation

Spec links point to the [October 2021 edition](https://spec.graphql.org/October2021/).

| Construct | Spec | Stories | Status | Evidence |
| --- | --- | --- | --- | --- |
| Root fields as operations (default root names) | [3.3.1](https://spec.graphql.org/October2021/#sec-Root-Operation-Types) | SC-D Root fields / *; K21, K25 QUERY / MUTATION / SUB *; REAL | covered | `=_0 m:QUERY \| n:books \| a:first \| a:after \| a:filter`, then `S_0 Arguments :: 3` and `S_0 Returns :: list of Book · never null · items never null` |
| Custom root operation type names | [3.3.1](https://spec.graphql.org/October2021/#sec-Root-Operation-Types) | K21 (`query: Library`, `mutation: LibraryMutation`); P21 (`Mutation` renamed to `LibraryMutation`) | engine: unsupported | The names are stored (`queryTypeName: Library`) but appear in no line; the rename shows no change, only the message of another change mentions `LibraryMutation.removeBook`. |
| Description and directives of a root operation type | [3.3.1](https://spec.graphql.org/October2021/#sec-Root-Operation-Types) | K21 (`"Entry points for reading…" type Library @auth(requires: READER)`) | engine: unsupported | gqlapi keeps them in `rootTypes.query`; the adapter has no entry for root types. |
| Schema description | [3.3](https://spec.graphql.org/October2021/#sec-Schema) | K21; P21 (description changed) | engine: unsupported | Only the outline title uses it; no entry line, and the change is invisible in P21. |
| Directives on the schema | [3.3](https://spec.graphql.org/October2021/#sec-Schema) | K21 (`schema @tag(name: "public")`) | engine: unsupported | Stored as `directives` on the document root; never shown. |
| Schema extension | [3.3.2](https://spec.graphql.org/October2021/#sec-Schema-Extension) | K21 (`extend schema { subscription: LibraryEvents }`) | covered | Merged by `buildSchema`: K21 SUB bookAdded exists. That it came from an extension is not shown (see "Needs a design decision"). |
| Descriptions on types, fields, arguments, enum values, input fields, directives | [3.2](https://spec.graphql.org/October2021/#sec-Descriptions) | SC-D Root fields / Query with arguments, Enum; K21, K25 passim; SC-D Coverage additions / Argument descriptions and deprecated arguments | partly | Engine reads every description as `q:` one step in. An enum value description goes on its own line (`=_1 e:PRINT` / `=_2 q:On a shelf`), the showcase puts it on the value's line (`=_1 e:DOG \| t:Dogs of any breed`). |
| Block strings, Markdown (lists, code fences, tables, links) | [2.9.4](https://spec.graphql.org/October2021/#sec-String-Value.Block-Strings) | K21 ENUM Format, QUERY search (code fence); K25 INPUT ProductBy (table) | covered | Newlines survive as the DSL escape and are restored by `src/lines/dsl.ts`; the Description component renders the Markdown. |
| Built-in scalars Int, Float, String, Boolean, ID | [3.5](https://spec.graphql.org/October2021/#sec-Scalars) | SC-D Object types / Object fields; K21 TYPE Book | engine: wrong | `GQL_WORD` in `from-rows.ts` maps `ID` to `ID` (`=_1 n:id \| t:ID`), the showcase reads it as `identifier` ("ID reads as identifier"). `Boolean` reads `yes / no`, `Float` reads `number`, which the showcase does not contradict. |
| Custom scalars | [3.5](https://spec.graphql.org/October2021/#sec-Scalars.Custom-Scalars) | SC-D Enums, inputs, scalars, directives / Custom scalar; K21 SCALAR JSON, DateTime | partly | The scalar entry is complete (`=_0 l:JSON \| t:scalar`, description). At a usage site the engine shows only the label (`=_0 n:publishedAt \| l:DateTime`); the showcase hangs `h:Scalar \| x:… \| h:Spec \| c:…` under the field. |
| `@specifiedBy` | [3.13.4](https://spec.graphql.org/October2021/#sec--specifiedBy) | SC-D Custom scalar; K21, K25 SCALAR DateTime / Money | partly | Entry: `=_1 h:Spec \| c:https://www.rfc-editor.org/rfc/rfc3339`. Not repeated at usage sites (see custom scalars). |
| Scalar extension | [3.5.6](https://spec.graphql.org/October2021/#sec-Scalar-Extensions) | K21 (`extend scalar DateTime @tag(name: "time")`) | engine: unsupported | The only thing an extension can add to a scalar is a directive, and type-level directives are dropped. |
| Object types and fields | [3.6](https://spec.graphql.org/October2021/#sec-Objects) | SC-D Object types / Object fields; K21 TYPE Book, Author, Magazine | covered | `=_0 l:Book`, fields one step in with `p:never null` on non-null outputs. |
| Order of fields | [3.6](https://spec.graphql.org/October2021/#sec-Objects.Field-Ordering) | K21 TYPE Book | engine: wrong | Source order `… author coAuthors tags ratings chapters grid publishedAt metadata cover pages pageCount isbn`; shown `… author publishedAt metadata isbn coAuthors tags ratings chapters grid cover pages pageCount`. The GraphApi document has source order; `sliceDocument` (`src/core/slice.ts`) assigns small members at once and queued ones later, so insertion order changes. Arguments (`books(filter, first, after)` shown `first, after, filter`) and enum values (`CANCELLED` before `REFUNDED` shown after it) are reordered the same way. |
| Field arguments | [3.6.1](https://spec.graphql.org/October2021/#sec-Field-Arguments) | SC-D Object types / Field with arguments; CMP; K21 TYPE Author, Book, Magazine; SC-D Coverage additions / Recursive type with field arguments | engine: wrong | Option A is produced; four defects, see [below](#field-arguments-in-the-e2e-output). |
| Argument defaults: scalar, enum, `null` | [3.6.1](https://spec.graphql.org/October2021/#sec-Field-Arguments) | SC-D Root fields / Query with arguments; K21 QUERY books | covered | `=_1 h:Default \| c:20`, `c:PRINT`, `c:null`. |
| Argument and input field defaults: lists and input objects | [3.10](https://spec.graphql.org/October2021/#sec-Input-Objects) | K21 QUERY books (`filter: BookFilter = {formats: [PRINT]}`), INPUT BookFilter (`formats: [Format!] = [PRINT, EBOOK]`) | partly | Printed as JSON: `c:{"formats":["PRINT"]}`, `c:["PRINT","EBOOK"]` (enum values in quotes, not GraphQL literals); `Float! = 1.0` prints `c:1`. The showcase only has `c:[]`. See "Needs a design decision". |
| Non-null argument or input field with a default | [5.4.2.1](https://spec.graphql.org/October2021/#sec-Required-Arguments) | K21 TYPE Book `cover(width: Int! = 200)`, INPUT AddBookInput `format: Format! = PRINT`, DIRECTIVE cost `weight: Int! = 1` | engine: wrong | Shown `=_1 n:width \| t:integer \| P:Required` with `h:Default \| c:200`. The specification: "An argument is required if the argument type is non-null and does not have a default value. Otherwise, the argument is optional"; the same holds for input fields. api-smart-diff agrees (making `first: Int = 20` into `Int! = 20` is non-breaking) while the line says `+P:Required`. |
| Field deprecation, with and without a reason | [3.6.2](https://spec.graphql.org/October2021/#sec-Field-Deprecation) | SC-D Object types / Deprecated field; SC-D Coverage additions / Deprecated root field; K21 TYPE Book `pages`, QUERY server | partly | Struck name and badge are right (`=_0 N:pages \| t:integer \| w:Deprecated`). The reason reads `=_1 h:Deprecated \| x:Use pageCount.` (showcase: `q:` under the name) and is repeated by `=_1 h:Directives \| c:@deprecated(reason: "Use pageCount.")`. Without a reason the default `No longer supported` is shown. |
| Object extensions | [3.6.3](https://spec.graphql.org/October2021/#sec-Object-Extensions) | K21 (`extend type Book { isbn: String }`) | covered | Merged: `=_1 n:isbn \| t:string` in TYPE Book. |
| Directive usages on fields and arguments | [3.13](https://spec.graphql.org/October2021/#sec-Type-System.Directives) | SC-D Enums, inputs, scalars, directives / Directive usage; K21 TYPE Book `cover`, `pageCount`, QUERY search `text` | partly | Engine: one detail `h:Directives \| c:@cost(weight: 3)` with code chips; showcase: one labelled line per directive, translated (`h:@auth \| x:requires role \| c:ADMIN`). Enum arguments are printed as strings: `@auth(requires: "READER")`. |
| Repeatable directive used twice | [3.13](https://spec.graphql.org/October2021/#sec-Type-System.Directives) | K21 TYPE Book `pageCount` | covered | `=_1 h:Directives \| c:@tag(name: "stats") \| c:@tag(name: "print")` |
| Directive usages on types (object, interface, union, enum, input, scalar) | [3.13](https://spec.graphql.org/October2021/#sec-Type-System.Directives) | K21 TYPE Author `@auth`, ENUM Format, IFACE Resource, UNION SearchResult, INPUT BookFilter, SCALAR JSON `@tag` | engine: unsupported | All stored as `directives` on the component; `entry()` in `src/formats/graphapi.ts` builds no section for them. |
| Directive usages on root fields | [3.13](https://spec.graphql.org/October2021/#sec-Type-System.Directives) | K21 MUTATION addBook `@auth(requires: LIBRARIAN)` | engine: unsupported | `graphqlRoot()` in `from-rows.ts` emits description and deprecation for the root field but not its directives. |
| Interfaces and their fields | [3.7](https://spec.graphql.org/October2021/#sec-Interfaces) | SC-D Object types / Interface and its types; K21 IFACE Node | covered | `=_0 l:Node \| t:interface`, shared fields. |
| Types implementing an interface (`Implemented by`) | [3.7](https://spec.graphql.org/October2021/#sec-Interfaces) | SC-D Interface and its types; SC-D Coverage additions / Root field returning an interface; K21 IFACE Node, QUERY node | engine: unsupported | gqlapi provides `implementedBy` (Author, Book, Magazine, Resource); the adapter ignores it. K21 QUERY node shows `S_0 Returns :: Node` and only `=_0 n:id`, no `o:Implemented by` switch. |
| `implements` on types | [3.6](https://spec.graphql.org/October2021/#sec-Objects) | K21 TYPE Book; SC-C Types / Interface added to a type | partly | Engine: a detail `=_1 h:Implements \| l:Node \| l:Resource`; the showcase writes `t:implements \| l:Node` on the type's line. |
| Interfaces implementing interfaces | [3.7](https://spec.graphql.org/October2021/#sec-Interfaces.Interfaces-Implementing-Interfaces) | K21 IFACE Resource; SC-D Coverage additions / Interface implementing an interface | partly | Engine: `=_0 l:Resource \| t:interface` then `=_1 h:Implements \| l:Node`; same difference in reading as above. |
| Interface extensions | [3.7.1](https://spec.graphql.org/October2021/#sec-Interface-Extensions) | K21 (`extend interface Node @tag(name: "global")`) | engine: unsupported | The extension adds a directive only; dropped like every type-level directive. |
| Unions | [3.8](https://spec.graphql.org/October2021/#sec-Unions) | SC-D Object types / Union; K21 UNION SearchResult, QUERY search | partly | Switch is right (`T=1 *Book \| Author \| Magazine`, chosen member's fields). The type line says `t:one of`, the showcase `t:one of 3 types`. |
| Union extensions | [3.8.1](https://spec.graphql.org/October2021/#sec-Union-Extensions) | K21 (`extend union SearchResult = Magazine`) | covered | Magazine is the third option. |
| Enums and values | [3.9](https://spec.graphql.org/October2021/#sec-Enums) | SC-D Enum; K21 ENUM Format, Role | partly | Entry lists one chip per value (`=_1 e:PRINT`), at usage sites one Allowed line (`h:Allowed \| e:PRINT \| e:EBOOK \| …`). Value descriptions on a separate line, see descriptions. |
| Deprecated enum values | [3.13.3](https://spec.graphql.org/October2021/#sec--deprecated) | SC-D Enum; K21 ENUM Format | partly | `=_1 N:AUDIO \| w:Deprecated` with the reason as `h:Deprecated` plus the duplicate `h:Directives \| c:@deprecated(…)`. In the Allowed line at usage sites the deprecated values are ordinary chips (`e:AUDIO`). |
| Directives on enum values | [3.13](https://spec.graphql.org/October2021/#sec-Type-System.Directives) | K21 ENUM Format `EBOOK @tag(name: "digital")` | covered | `=_2 h:Directives \| c:@tag(name: "digital")` |
| Enum extensions | [3.9.1](https://spec.graphql.org/October2021/#sec-Enum-Extensions) | K21 (`extend enum Role { ADMIN }`) | covered | `=_1 e:ADMIN` |
| Input objects and input fields | [3.10](https://spec.graphql.org/October2021/#sec-Input-Objects) | SC-D Root fields / Mutation with an input object; K21 INPUT AddBookInput, MUTATION addBook | covered | Non-null input fields read `P:Required`; the input opens in place under its argument. |
| Recursive input objects | [3.10](https://spec.graphql.org/October2021/#sec-Input-Objects.Circular-References) | K21 INPUT BookFilter (`and: [BookFilter!]`) | covered | `=_2 n:and \| t:list of \| l:BookFilter \| o:↻ same fields as above \| p:items never null` |
| Input object extensions | [3.10.1](https://spec.graphql.org/October2021/#sec-Input-Object-Extensions) | K21 (`extend input BookFilter { isbn: String }`) | covered | `=_1 n:isbn \| t:string` in INPUT BookFilter. |
| Lists and non-null, one level (`[T]`, `[T!]`, `[T]!`, `[T!]!`) | [3.12.1](https://spec.graphql.org/October2021/#sec-Combining-List-and-Non-Null) | SC-D Coverage additions / Lists and non-null, one level; SC-D Object types / Object fields; K21 TYPE Book `tags`, `ratings`, `chapters`, `coAuthors` | covered | `[String]!` → `t:list of string \| p:never null`; `[String!]!` → `p:never null \| p:items never null`; input `[ID!]!` → `P:Required \| p:items never null`. The older showcase case "Object fields" reads `[String!]!` as `list of string \| p:never null` without the item mark. |
| Nested lists | [3.11](https://spec.graphql.org/October2021/#sec-List) | K21 TYPE Book `grid: [[Int!]]` | engine: wrong | `=_1 n:grid \| t:list of list of integer \| p:items never null`: the mark belongs to the inner list's items but reads as if the outer list's items (the inner lists) were never null. See "Needs a design decision". |
| Recursive object types | [3.6](https://spec.graphql.org/October2021/#sec-Objects) | K21 TYPE Author, Book; REAL 30 mutually recursive GraphQL types; SC-D Coverage additions / Recursive type with field arguments | partly | Repeats fold with `o:↻ same fields as above` like the JSON Schema showcase, but a repeated field loses its signature (defect 1 below). |
| Custom directive definitions: description, arguments, defaults, locations | [3.13](https://spec.graphql.org/October2021/#sec-Type-System.Directives.Custom-Directives) | K21 DIRECTIVE auth, tag, cost; K25 DIRECTIVE cacheControl | partly | Engine: `=_0 l:tag \| t:directive`, `=_1 h:Locations \| e:SCHEMA \| …`, `=_1 C:Arguments`, argument lines. No showcase case; see "Needs a design decision". Built-in `@deprecated` (and `@oneOf` in 2025) appear as DIRECTIVE entries because gqlapi stores built-ins that are used. |
| `repeatable` directive definitions | [3.13](https://spec.graphql.org/October2021/#sec-Type-System.Directives) | K21 DIRECTIVE tag | engine: unsupported | `repeatable: true` is in the document; no line says it. |
| Subscriptions | [3.3.1](https://spec.graphql.org/October2021/#sec-Root-Operation-Types) | SC-D Root fields / Subscription; K21 SUB bookAdded; K25 SUB orderStatus | partly | `=_0 m:SUBSCRIPTION \| n:bookAdded \| a:format`, but `S_0 Returns :: Book · never null` where the showcase says `Returns :: a stream of Adoption · never null`. |

## October 2021: changes

| Change | Stories | Status | Evidence |
| --- | --- | --- | --- |
| Field added / removed | SC-C Fields / Field added and removed; P21 TYPE Book (`identifiers`), TYPE Author (`url`) | covered | `+n1 n:identifiers …`, `-b1 n:url \| t:string \| p:never null` |
| Root field added | SC-C Coverage additions / Root field added; P21 QUERY shelves | engine: wrong | The entry is tinted right (`+n0 m:QUERY \| n:shelves`, `S+0 Returns …`), but it lists members only the before version has: `+_2 n:legacy \| t:yes / no` (argument removed from `Book.cover`), `+_2 n:url` under `author`, `+_2 h:Directives \| c:@auth(requires: "READER")` (usage removed). |
| Root field removed | SC-C Coverage additions / Root field removed; P21 QUERY popular | engine: wrong | The signature is right (`-_0 n:cover \| a:width \| a:height \| a:legacy`) but the argument lines under it include the after-only `-_1 n:size` and `-_1 n:scale`. The same happens in P21 TYPE Shelf (added). |
| Output nullability, both ways | SC-C Fields / Output nullability, both ways; P21 TYPE Book | covered | `~b1 n:title \| t:string \| -p:never null`, `~n1 n:subtitle \| t:string \| +p:never null` |
| Root field nullability, both ways | SC-C Coverage additions / Root field may now be null; P21 QUERY author, QUERY book, MUTATION removeBook | partly | Engine: `S_0 Returns` then `~b0 h:Type \| l:Author \| -p:never null`; the showcase (and SC-C Types / Root field type replaced) puts the change on the operation line. |
| Argument nullability, both ways | SC-C Arguments and inputs / Argument became required, removed; SC-C Coverage additions / Argument no longer required; P21 QUERY book (`id: ID!` → `ID`), TYPE Book (`height: Int!` → `Int`) | covered | `~n0 n:id \| t:ID \| -P:Required` |
| Argument becomes non-null but keeps a default | P21 QUERY books (`first: Int = 20` → `Int! = 20`) | engine: wrong | `~n0 n:first \| t:integer \| +P:Required` although the argument stays optional and api-smart-diff rates it non-breaking. |
| List item nullability | SC-C Fields / List and item nullability; P21 TYPE Book (`tags`, `ratings`) | covered | `~b1 n:tags \| t:list of string \| -p:items never null`, `~n1 n:ratings \| … \| +p:items never null` |
| Argument added (optional, required, required with a default) | SC-C Arguments and inputs / Argument added; P21 QUERY books, TYPE Book `cover`, TYPE Author `books` | covered | `+b1 n:size \| t:string \| P:Required`, `+r1 n:scale \| t:number \| P:Required` with `+_2 h:Default \| c:1`, signature `-a:legacy \| +a:size \| +a:scale` |
| Argument removed | SC-C Arguments and inputs / Argument became required, removed; P21 QUERY books (`offset`) | covered | `-b0 n:offset \| t:integer`, signature `-a:offset` |
| Argument default changed | SC-C Arguments and inputs / Argument type and default; P21 TYPE Book `cover(width)` | covered | `~r2 h:Default \| -c:200 \| +c:300` |
| Enum value added / removed | SC-C Types / Enum value added and removed; P21 ENUM Format, ENUM Role | covered | `-b1 e:MICROFILM`, `+r1 e:PODCAST`, `+n1 e:ADMIN`; at usage sites `~b2 h:Allowed \| … \| -e:MICROFILM \| … \| +e:PODCAST` |
| Enum value deprecated | SC-C Deprecation and directives / Enum value deprecated; P21 ENUM Format `AUDIO` | engine: wrong | `~d1 e:AUDIO \| +w:Deprecated` is right, but the new reason line is not marked: `=_2 h:Deprecated \| x:Use EBOOK.` (the mark is on `/deprecation`, the detail looks up `/deprecation/reason`). |
| Deprecation removed | P21 TYPE Book `isbn` | engine: wrong | `~d0 n:isbn \| t:string \| -w:Deprecated` followed by an unmarked `=_1 h:Deprecated \| x:Use identifiers.`, so the reason still reads as current. |
| Deprecation reason changed | SC-C Deprecation and directives / Deprecated, reason changed; P21 TYPE Book `pages` | covered | `~d1 h:Deprecated \| -x:Use pageCount. \| +x:Use pageCount (counted without covers).` |
| Union member added / removed | SC-C Types / Union member added and removed; P21 UNION SearchResult, QUERY search | covered | `T=1 Book \| Author \| *+Shelf \| -Magazine` |
| Interface removed from a type | SC-C Coverage additions / Interface removed from a type; P21 TYPE Author | covered | `~b1 h:Implements \| l:Node \| -l:Resource` |
| Interface added to a type that had none | SC-C Types / Interface added to a type; P21 TYPE Magazine | engine: wrong | api-smart-diff reports "risky · Added implemented interface Node", the line is unmarked: `=_1 h:Implements \| l:Node`. |
| Interface starts implementing an interface | SC-C Coverage additions / Interface starts implementing an interface; P21 IFACE Resource | engine: wrong | Same: `=_1 h:Implements \| l:Node` unmarked; only the added field shows (`+n1 n:id …`). |
| Type kind changed (object → interface) | SC-C Types / Type kind changed; P21 TYPE Owner (removed), IFACE Owner (added), QUERY owner | partly | The two entries are right. At the usage site QUERY owner the breaking change ("from object type Owner to interface Owner") has no marked line: `=_0 m:QUERY \| n:owner`, `S_0 Returns :: Owner`. |
| Type added / removed | P21 TYPE Shelf, TYPE Owner | covered | `+n0 l:Shelf`, `-b0 l:Owner` (but see "Root field added" for members leaking into whole entries). |
| Input field added (required, optional, with default) / removed | SC-C Arguments and inputs / Input field added; P21 INPUT BookFilter, INPUT AddBookInput | covered | `+b1 n:language \| t:string \| P:Required`, `+n1 n:available`, `-b1 n:legacyCode`, `+r1 n:format \| l:Format` |
| Input field default changed | P21 INPUT BookFilter `minPages` | covered | `~r2 h:Default \| -c:1 \| +c:10` |
| Directive usage added / removed on a field | SC-C Deprecation and directives / Directive added on a field; P21 TYPE Book `price` | covered | `-a1 h:Directives \| c:@auth(requires: "READER")` |
| Directive usage argument changed | SC-C Deprecation and directives / Directive added on a field; P21 TYPE Book `shelf` | engine: wrong | The line is unmarked and the diff meta is printed: `=_1 h:Directives \| c:@tag(name: "internal", note: "not public", $diff: {"note":{"action":"add","type":"annotation"}})`. `read()` in `src/formats/graphapi.ts` stringifies `d.meta` of the merged document, which carries `$diff`. |
| Directive usage added on a type | P21 TYPE Book (`@tag(name: "lending")`) | engine: unsupported | Counted in the entry status (annotation) but no line shows it. |
| Directive definition: location added, argument added | P21 DIRECTIVE auth, DIRECTIVE tag | covered | `~n1 h:Locations \| e:FIELD_DEFINITION \| +e:OBJECT`, `+n1 n:note \| t:string` |
| Directive definition becomes repeatable | P21 DIRECTIVE tag | engine: unsupported | "non-breaking · Added repeatable status" has no line. |
| Description added, changed, removed | P21 QUERY books, TYPE Author `bio` | covered | `~a1 -q:Books in the catalog. \| +q:Books in the catalog, newest first.` |
| `@specifiedBy` URL changed | P21 SCALAR DateTime | covered | `~a1 h:Spec \| -c:https://example.com/datetime-v1 \| +c:https://example.com/datetime-v2` |
| Root operation type renamed, schema description changed | P21 (`mutation: Mutation` → `LibraryMutation`; schema description) | engine: unsupported | No line anywhere (see documentation table). |

Two further observations, not counted: entries whose own definition did not change but whose referenced types did are summarised as `unchanged · no changes` while their lines show changes (P21 QUERY search shows `T=0 Book \| Author \| *+Shelf \| -Magazine`; P21 MUTATION addBook shows a risky `+r1 n:format`); and GraphQL has no rename, so renamed fields read as remove + add (SC-C Fields / Field renamed covers the pairing).

## September 2025: additions

Spec links point to the [September 2025 edition](https://spec.graphql.org/September2025/). Everything in the October 2021 tables applies unchanged; this table lists only what the new edition adds.

| Construct | Spec | Stories | Status | Evidence |
| --- | --- | --- | --- | --- |
| OneOf input objects (`@oneOf`) | [3.10.1](https://spec.graphql.org/September2025/#sec-OneOf-Input-Objects), [3.13.5](https://spec.graphql.org/September2025/#sec--oneOf) | SC-D Enums, inputs, scalars, directives / Exactly one input field; K25 INPUT ProductBy, PaymentInput, QUERY product, MUTATION placeOrder | engine: unsupported | gqlapi encodes it only as `directives: [{ $ref: "#/components/directives/oneOf" }]` on the input. The engine shows a plain input: `=_0 l:ProductBy \| t:input` and every field, `=_0 n:by \| l:ProductBy \| P:Required` with all members open; the showcase reads `=_0 z:▾ \| n:by \| l:PetBy \| t:one of \| P:Required` with a switch. |
| An input object becomes `@oneOf` | P25 INPUT ProductBy, QUERY product | engine: unsupported | "breaking · Added directive @oneOf to input type ProductBy" has no line; QUERY product, where callers feel it, is `unchanged · no changes`. |
| Member added to a `@oneOf` input | SC-C Coverage additions / Member added to a @oneOf input; P25 INPUT ProductBy, PaymentInput | partly | Engine: `+n1 n:gtin \| t:string` (a plain input field). The showcase reads it as a new tab. |
| `@deprecated` on arguments (root fields and nested fields) | [3.13.3](https://spec.graphql.org/September2025/#sec--deprecated) | SC-D Coverage additions / Argument descriptions and deprecated arguments; K25 QUERY products `page`, TYPE Product `price(inCents)`, MUTATION placeOrder `note` | partly | `=_0 N:page \| t:integer \| w:Deprecated` is right; the reason is `h:Deprecated \| x:…` plus the duplicate `h:Directives \| c:@deprecated(…)` (as for fields). The signature keeps the plain name (`a:page`). |
| `@deprecated` on input fields | [3.13.3](https://spec.graphql.org/September2025/#sec--deprecated) | SC-D Coverage additions / Deprecated input field; K25 INPUT AddressInput `zip`, PaymentInput `voucher` | partly | `=_1 N:zip \| t:string \| w:Deprecated` with the same reason and duplicate lines. |
| Argument / input field deprecated, undeprecated | SC-C Coverage additions / Arguments: description and deprecation, Input field deprecated; P25 QUERY products, INPUT AddressInput, MUTATION placeOrder | engine: wrong | Badges are marked (`~d0 n:page \| t:integer \| +w:Deprecated`, `~d0 n:sort \| t:string \| -w:Deprecated`), reason lines are not (`=_1 h:Deprecated \| x:Sorting is fixed.` stays after the deprecation is gone). |
| `@deprecated(reason: String! = …)` (reason non-null) | [3.13.3](https://spec.graphql.org/September2025/#sec--deprecated) | K25 MUTATION placeOrder `note @deprecated` | covered | The default reason is shown: `=_1 h:Deprecated \| x:No longer supported`. |
| Descriptions on arguments, input fields, directive arguments, enum values | [3.2](https://spec.graphql.org/September2025/#sec-Type-System-Descriptions) | K25 TYPE Product, INPUT ProductBy, DIRECTIVE cacheControl, ENUM OrderStatus; P25 (added, changed) | covered | `=_2 q:ISO 4217 currency.`, `~a2 -q:Seconds the result stays fresh. \| +q:Seconds the result stays fresh; 0 turns caching off.`, `+a2 q:Placed, not paid yet.` |
| Markdown tables in block strings, Unicode text | [2.10.4](https://spec.graphql.org/September2025/#sec-String-Value) | K25 INPUT ProductBy, TYPE Product `name` | covered | Text passes through unchanged (`Größe, 尺寸`, emoji). |
| Explicit schema definition with default names | [3.3](https://spec.graphql.org/September2025/#sec-Schema) | K25 | covered | Same entries as without the `schema` block. |
| Descriptions on executable definitions (operations, fragments) | [2.2](https://spec.graphql.org/September2025/#sec-Descriptions) | — | n/a | Not part of a type system; the viewer reads schemas only. |
| Schema coordinates | [2.14](https://spec.graphql.org/September2025/#sec-Schema-Coordinates) | — | n/a | Nothing to render. api-smart-diff messages already name elements that way (`argument first of field Query.books`). |
| Introspection: `isOneOf`, `includeDeprecated` on `args` and `inputFields`, `__InputValue.isDeprecated` | [4.2](https://spec.graphql.org/September2025/#sec-Schema-Introspection) | — | n/a | `src/worker/convert.ts` reads SDL only; an introspection result is not an accepted input (gqlapi's `buildFromIntrospection` is not wired in). |

## Field arguments in the e2e output

The e2e path does produce option A of §5.1 "GraphQL field arguments". For a nested field, `fieldLine()` in `src/lines/adapters/from-rows.ts` adds one `argument` token per argument row (`prefix === 'arg'`) after the name, and `bodyLines()` emits a `caption` line `Arguments`, the argument lines and, when the field returns fields, a `caption` line `Returns` with the type's label. Root fields go through `graphqlRoot()`: the signature on the operation line and `Arguments` / `Returns` section bars. K21 TYPE Author:

```text
=_1 n:books | a:first | a:after | t:list of | l:Book | p:never null | p:items never null
=_2 q:Books of the author, newest first.
=_2 C:Arguments
=_2 n:first | t:integer
=_3 h:Default | c:10
=_2 n:after | t:string
=_2 C:Returns | l:Book
=_2 n:id | t:ID | p:never null
```

This matches SC-D Object types / Field with arguments and CMP (captions at the depth of the lines they head; the layout moves them one step left). In changes the signature marks names per side (`a:width | a:height | -a:legacy | +a:size | +a:scale`, P21 TYPE Book). Four defects:

1. **A repeated (folded) field loses its signature.** The argument tokens are taken from the row's children, and a repeat is not expanded. K21 QUERY books: `=_1 n:books | t:list of | l:Book | o:↻ same fields as above | p:never null | p:items never null` (source `books(first: Int = 10, after: String)`); in P21 the added `after` is invisible there for the same reason. SC-D Coverage additions / Recursive type with field arguments shows the expected line.
2. **A field with arguments that returns a union puts the switch before the captions and has no RETURNS caption.** `bodyLines()` emits `choiceLines()` first and adds `Returns` only when non-variant children remain. K21 TYPE Magazine, `staff(first: Int = 3): [Staff!]!`:

   ```text
   =_1 n:staff | a:first | t:list of | l:Staff | p:never null | p:items never null
   =_2 q:A field with arguments that returns a union.
   T=2 *Editor | Translator
   =_2 n:name | t:string | p:never null
   =_2 C:Arguments
   =_2 n:first | t:integer
   =_3 h:Default | c:3
   ```

3. **A field with arguments that returns an enum lists the enum definition after RETURNS** (one line per value with descriptions and directives) instead of the `Allowed` line a field without arguments gets, because the early `allowedLine()` branch only runs when every child is an enum value. K21 TYPE Magazine, `formatOf(issue: Int!): Format`: `=_2 C:Returns | l:Format`, `=_2 e:PRINT`, `=_3 q:On a shelf`, `=_2 e:EBOOK`, `=_3 h:Directives | c:@tag(name: "digital")`, `=_2 N:AUDIO | w:Deprecated`, …
4. **Arguments are not in source order** (see "Order of fields"): `cover(width: Int! = 200, height: Int, format: Format = PRINT)` reads `a:height | a:format | a:width`.

Two smaller points: a field with arguments that returns a scalar gets an `Arguments` caption and no `Returns` caption (`=_0 n:cover | a:height | a:format | a:width | t:string`), which is consistent with the showcase; and non-null arguments with a default read `Required` (see the documentation table).

## Engine gaps, by place

| Where | Gap | Documents |
| --- | --- | --- |
| `src/core/slice.ts` `sliceDocument` | Members are copied breadth first: primitive-only values are assigned at once, larger ones when dequeued, so object key order (fields, arguments, enum values, input fields, and in other formats properties) differs from the document. | K21 TYPE Book, QUERY books; K25 MUTATION placeOrder, ENUM OrderStatus |
| `src/formats/graphapi.ts` `entry()` | No section for type-level `directives`, `implementedBy` of interfaces, `repeatable` of directives; no entry for the schema (description, directives, root type names, `rootTypes`). | K21; P21 |
| `src/formats/graphapi.ts` `read()` | Directive usage text is built from `d.meta` including `$diff` of the merged document; enum arguments print as strings (`"READER"`), because `meta` holds them as strings. | P21 TYPE Book `shelf`; P25 TYPE Product `price` |
| `src/formats/graphapi.ts` / gqlapi | `@oneOf` is a directive usage only; nothing marks the input as one of. | K25, P25 |
| `src/lines/adapters/from-rows.ts` `gqlType()` | `Required` for non-null with a default; `items never null` ambiguous for nested lists; `ID` not read as identifier. | K21 TYPE Book `cover`, `grid` |
| `src/lines/adapters/from-rows.ts` `fieldLine()` / `bodyLines()` | Signature missing on repeats; union return before captions without RETURNS; enum return listed as a definition. | K21 QUERY books, TYPE Magazine |
| `src/lines/adapters/from-rows.ts` `graphqlRoot()` | Root field directives not shown; subscriptions do not say "a stream of". | K21 MUTATION addBook, SUB bookAdded |
| `src/lines/adapters/from-rows.ts` details | The deprecation reason is a `Deprecated` detail and is repeated by the `@deprecated` directive usage; the reason line keeps no mark when the deprecation is added or removed. | K21 TYPE Book `pages`; P21 ENUM Format, TYPE Book `isbn`; P25 QUERY products |
| `src/lines/adapters/from-rows.ts` `typeEntry()` | A key/value section that appears as a whole (`interfaces` on a type that had none) gives an unmarked line. | P21 TYPE Magazine, IFACE Resource |
| whole added / removed entries (`fromRows` with `status` added / removed) | Lines for members that exist only on the other side are kept and get the entry's tint. | P21 QUERY shelves, QUERY popular, TYPE Shelf |
| usage site of a changed type kind | The return type's kind change has no line. | P21 QUERY owner |

## Needs a design decision

These constructs are shown by the engine in some way, or not at all, and §5.1 does not say how they read. A proposed reading is given for each; no showcase case was invented for them.

| Construct | Proposed reading |
| --- | --- |
| Custom root operation type names, root type description and directives | A schema entry (outline group "Schema") whose first line is `l:Schema` with the description under it, then one line per root: `=_1 m:QUERY \| l:Library` (a name that differs from the default is the only thing shown). The root type's description and directives hang under its line like details. A rename is `~b1 m:MUTATION \| -l:Mutation \| +l:LibraryMutation`. |
| Schema description and schema directives | In the same schema entry: `=_1 q:…` and the directive detail lines, like a type's. |
| Directive usages on types (object, interface, union, enum, input object, scalar) | In the type entry, detail lines right under the type's line, before the fields, in the same form as field directives. At a usage site (a field of that type) they are not repeated, to keep a field's details about the field. Needs a decision because a detail under `n:author \| l:Author` would read as a detail of the field. |
| Directive definitions: locations, `repeatable`, built-ins | `=_0 l:tag \| t:directive \| p:repeatable`, then `h:Locations` with location chips in words (`field`, `argument`, `enum value` rather than `FIELD_DEFINITION`), then `C:Arguments` and the argument lines, as the engine does. Built-in definitions (`@deprecated`, `@oneOf`, `@specifiedBy`) are hidden unless the document redefines them. |
| Field directives: one detail with code chips, or one labelled line per directive | The showcase uses one line per directive with a translated reading (`h:@auth \| x:requires role \| c:ADMIN`); the engine one `Directives` detail with GraphQL code. A rule for which directives are translated (only built-ins?) and how unknown ones read is needed. |
| Deprecation reason: description or labelled detail; the duplicate `@deprecated` usage | Proposal: the reason as `q:` under the struck name (as in the showcase), and `@deprecated` never listed among directives because the badge already says it. |
| Non-null argument or input field with a default | `n:first \| t:integer` without `Required`, `h:Default \| c:20`, and no pill (it can be omitted, and null cannot be sent, which matters less to a reader than the default). Becoming non-null with a default is then a change of nothing visible but the type; alternatively a small pill `never null` on inputs. |
| Defaults that are lists or input objects | GraphQL literal syntax in a code chip: `c:{formats: [PRINT]}`, `c:[PRINT, EBOOK]`, `c:1.0` for a Float. Strings keep the §5.1 quote rule (no quotes unless they read as another type). |
| Nested lists | Spell each level: `[[Int!]]` → `t:list of lists of integer \| p:inner items never null`, or move the marks into the phrase: `list of (list of integer, never null items)`. Same question for `[[Int]!]` (inner lists never null). |
| `items never null`: pill or note | The showcase uses a pill in Returns bars and in "Lists and non-null, one level", a note (`o:items never null` / `o:items may be null`) in SC-C Fields / List and item nullability, and nothing in SC-D Object fields. One reading is needed. |
| Deprecated values in an Allowed line, deprecated names in a signature | Struck chips (`e:` with a deprecated look) and struck argument names in the signature; today neither token kind has a deprecated variant. |
| `@oneOf` input that becomes `@oneOf` (or stops being one) | The owner's line changes `+t:one of` and the field list turns into a switch; in side by side the before side keeps the field list. Since a switch shows one option at a time, the change might be easier to read as a note on the owner (`+o:exactly one field`) with the fields kept as lines. |
| Where a type came from (type extensions) | Probably nothing: the viewer shows the schema, not the SDL. If wanted, a note `o:from extension` on the members an `extend` added, like `from Person` for `allOf`. |
| Entry status when only referenced types changed | Whether QUERY search should be `unchanged` while its lines show a union member added (it is the union that changed), or `changed through Book` so the outline does not hide breaking changes callers feel (P25 QUERY product with a `@oneOf` added to its argument type). |
| Subscription that returns a scalar or enum | "a stream of" in the Returns bar (`Returns :: a stream of OrderStatus · never null`), as for objects. |
