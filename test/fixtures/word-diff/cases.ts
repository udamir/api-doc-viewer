// Fixtures for the description word diff (api-viewer-next#004): the PoC's 32 edge pairs and 24 realistic pairs, as
// Markdown source. Tests render them with #001's renderMarkdown, plain and with link rules plus a schema resolver.
import { compileLinkRules } from '../../../src/core/link-rules'
import { renderMarkdown, type DescriptionLinks, type SchemaTarget } from '../../../src/core/md-render'

/** [name, old Markdown, new Markdown] */
export type Pair = [name: string, before: string, after: string]
/** [want, old Markdown, new Markdown]: 'word' = a word diff reads well, 'whole' = a rewrite (falls back) */
export type Realistic = [want: 'word' | 'whole', before: string, after: string]

export const PET: SchemaTarget = { entry: 'pets.yaml:schemas/Pet', title: 'Pet' }
export const ORDER: SchemaTarget = { entry: 'pets.yaml:schemas/Order', title: 'Order' }

/** a ticket rule (external link with the span.lb-ext icon) */
export const RULES = compileLinkRules([
  { pattern: '\\b[A-Z][A-Z0-9]+-\\d+\\b', href: 'https://yt.example.com/issue/$0', title: 'Issue $0' },
])
/** a resolver that knows Pet and Order, as a code span or as a ref link */
export const resolver =
  (pet: SchemaTarget = PET): NonNullable<DescriptionLinks['resolve']> =>
  (text) =>
    text === 'Pet' || text === '#/components/schemas/Pet'
      ? pet
      : text === 'Order' || text === '#/components/schemas/Order'
        ? ORDER
        : undefined

export const RICH: DescriptionLinks = { rules: RULES, resolve: resolver() }

/** Markdown → HTML through #001's renderer, plain or rich (rules + resolver) */
export const plain = (md: string): string => renderMarkdown(md)
export const rich = (md: string, links: DescriptionLinks = RICH): string => renderMarkdown(md, links)

/** extra sources with ticket links, author strikethrough, author entities and a ref link, for the property test */
export const RICH_BASES: string[] = [
  'Fixed in BLR-11, see also BLR-12 and the [the pet](#/components/schemas/Pet) schema. ~~old~~ note &copy; 2024.',
  'Returns `Pet` or `Order` objects.\n\n- first BLR-21 item\n- second ~~gone~~ item\n- third item &amp; more',
  'Tom &amp; Jerry &lt;T&gt; it&#39;s **bold** and *slanted* text with [a link](https://a.example.com/x) here.',
  'Intro text for the code.\n\n```\nconst a = 1\n  const b = 2\n```\n\n> quoted BLR-31 text',
]

export const EDGE: Pair[] = [
  ['plain word change', 'Returns the pet by id.', 'Returns the order by id.'],
  ['insert words', 'Creates a pet.', 'Creates a new pet in the store.'],
  ['link target change', 'See [the guide](https://a.example.com/g) for details.', 'See [the guide](https://b.example.com/g) for details.'],
  ['link text change', 'See [the guide](https://a.example.com/g) for details.', 'See [the manual](https://a.example.com/g) for details.'],
  ['code span change', 'Returns `Pet` always.', 'Returns `Order` always.'],
  ['code span word inside', 'Use `GET /pets` now.', 'Use `GET /pets/{id}` now.'],
  ['emphasis added', 'This is important.', 'This is **important**.'],
  ['emphasis text change', 'This is **very** important.', 'This is **really** important.'],
  ['list item changed', '- one\n- two\n- three', '- one\n- 2\n- three'],
  ['list item added', '- one\n- two', '- one\n- two\n- three'],
  ['paragraph added', 'First.', 'First.\n\nSecond paragraph.'],
  ['paragraph removed', 'First.\n\nSecond paragraph.', 'First.'],
  ['code block edit', '```json\n{"a": 1}\n```', '```json\n{"a": 2}\n```'],
  ['heading+table', '# T\n\n| a | b |\n|---|---|\n| 1 | 2 |', '# T\n\n| a | b |\n|---|---|\n| 1 | 3 |'],
  ['entities', 'a &lt; b & c', 'a &lt; b & d'],
  ['rewritten (low similarity)', 'Deletes the pet from the store permanently.', 'Lists every order placed by customers this month.'],
  ['nested list', '- a\n  - b\n  - c\n- d', '- a\n  - b\n  - x\n- d'],
  ['ordered list renumber', '1. one\n2. two', '1. one\n2. two\n3. three'],
  ['blockquote', '> quoted text here\n\nafter', '> quoted words here\n\nafter'],
  ['image', 'Logo ![alt](https://x/a.png) shown', 'Logo ![alt](https://x/b.png) shown'],
  ['raw html span', 'Use <span class="x">this</span> value', 'Use <span class="x">that</span> value'],
  ['autolink changed', 'Docs at https://a.example.com/x here', 'Docs at https://b.example.com/x here'],
  ['bold removed', 'This is **important** text', 'This is important text'],
  ['link removed', 'See [the guide](https://a.example.com) now', 'See the guide now'],
  ['link added', 'See the guide now', 'See [the guide](https://a.example.com) now'],
  ['code span to plain', 'Returns `Pet` always here', 'Returns Pet always here'],
  ['identical', 'Same text here.', 'Same text here.'],
  ['whitespace only', 'A  b\n\nc', 'A b\n\nc'],
  ['unicode', 'Возвращает список питомцев пользователя', 'Возвращает список заказов пользователя'],
  ['list to paragraph', '- one\n- two', 'one two'],
  ['entities & ampersand', 'Tom &amp; Jerry <b>', 'Tom &amp; Jerry <i>'],
  ['empty old (not a diff case)', '', 'New text.'],
]

export const REALISTIC: Realistic[] = [
  ['word', 'Returns the list of pets owned by the current user.', 'Returns the list of pets owned by the authenticated user.'],
  ['word', 'Maximum number of items to return. Defaults to 20.', 'Maximum number of items to return. Defaults to 50, at most 200.'],
  ['word', 'The unique identifier of the order.', 'The unique identifier of the order (UUID).'],
  [
    'word',
    'Creates a new customer account and sends a confirmation email.',
    'Creates a new customer account and sends a confirmation email within 5 minutes.',
  ],
  ['word', 'Deprecated, use `GET /v2/pets` instead.', 'Deprecated, use `GET /v3/pets` instead.'],
  [
    'word',
    'See [the pricing guide](https://docs.example.com/pricing) for the rates.',
    'See [the pricing guide](https://docs.example.com/pricing/v2) for the rates.',
  ],
  [
    'word',
    'Status of the payment. One of `pending`, `paid`, `failed`.',
    'Status of the payment. One of `pending`, `paid`, `failed`, `refunded`.',
  ],
  ['word', 'Timestamp when the invoice was issued, in UTC.', 'Timestamp when the invoice was issued, in ISO 8601 UTC.'],
  ['word', 'Requires the **admin** role.', 'Requires the **manager** role.'],
  [
    'word',
    'Updates a pet.\n\nThe request body must contain the full object.',
    'Updates a pet.\n\nThe request body must contain the full object, partial updates are not supported.',
  ],
  ['word', '- name is required\n- age must be positive', '- name is required\n- age must be positive\n- tags are optional'],
  ['word', 'Name of the shipping carrier.', 'Name of the shipping carrier, as registered in the carrier directory.'],
  ['word', 'Deletes the pet.', 'Deletes the pet and all its photos.'],
  ['word', 'A pet resource.', 'A pet resource. Updated.'],
  ['word', 'The amount in minor units.', 'The amount in minor currency units.'],
  ['word', 'Rate limit: 100 requests per minute per API key.', 'Rate limit: 60 requests per minute per API key.'],
  ['word', 'Returns 404 when the order does not exist.', 'Returns 404 when the order does not exist or belongs to another tenant.'],
  ['word', 'Pass the token in the `Authorization` header.', 'Pass the token in the `X-Api-Key` header.'],
  ['whole', 'Deletes the pet from the store permanently.', 'Lists every order placed by customers this month.'],
  [
    'whole',
    'The owner of the resource. Only the owner may delete it.',
    'Opaque cursor returned by the previous page; omit for the first page of results.',
  ],
  [
    'whole',
    'Creates a new customer account and sends a confirmation email.',
    'Retrieves billing statements for the selected fiscal quarter, grouped by region and currency.',
  ],
  ['whole', 'Operations on pets.', 'Everything related to shipping, tracking numbers, carriers and delivery estimates for placed orders.'],
  [
    'whole',
    'Legacy endpoint kept for old mobile clients, will be removed after the migration to the v3 gateway completes.',
    'Streams audit events as server-sent events; reconnect with the last event id header to resume without gaps.',
  ],
  ['whole', 'The name.', 'A free-form text the customer typed in the checkout form, trimmed and limited to 500 characters.'],
]
