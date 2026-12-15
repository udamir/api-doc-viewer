// The "long values" comparison of the adaptive stories (api-viewer-next#008): the pet store's v2.0.0 and a v2.1.0 with
// a long operation description, a long field description, long enum names, and a long pattern and default (the
// prototype's `temp/prototypes/adaptive-layout/capture/gen-long.mjs`). On a narrow shell they wrap inside their lines.
import { EXAMPLES } from '../../docs/.vitepress/examples/examples'

/** the pet store's v2.0.0 (the `openapi` example's later version) */
async function v2(): Promise<string> {
  const ex = EXAMPLES.find((e) => e.id === 'openapi')
  const input = (await ex?.after()) as { text?: string } | undefined
  if (!input?.text) throw new Error('no pet store v2.0.0')
  return input.text
}

/** v2.0.0 with the long values (each replaced text must be there: a changed example fails loudly) */
function longer(s: string): string {
  const rep = (a: string, b: string) => {
    if (!s.includes(a)) throw new Error(`long values: missing ${a}`)
    s = s.replace(a, () => b)
  }
  s = s.replace('version: 2.0.0', 'version: 2.1.0')
  rep(
    '      operationId: showPetById\n',
    "      operationId: showPetById\n      description: Returns every stored attribute of one pet, including the owner's contact details when the caller is allowed to see them, and the full category path from the root of the tree down to the pet's own category, so a client does not have to walk the tree itself.\n",
  )
  rep(
    "description: The pet's name, as shown on the collar }",
    "description: \"The pet's name exactly as it is shown on the collar tag and on the vaccination card, including any honorifics, kennel prefixes and registered suffixes that the breeder added when the litter was entered into the studbook\" }",
  )
  rep('      enum: [dog, cat, fish]', '      enum: [dog, cat, fish, domesticShorthairTabbyMixedBreedWithWhiteMarkings, netherlandDwarfRabbitLopEaredBroken]')
  rep(
    '        birthDate: { type: string, format: date }\n    NewPet:',
    "        birthDate: { type: string, format: date }\n        microchipRegistrationAuthorityIdentifier: { type: string, pattern: '^[A-Z]{2}-[0-9]{4}-[A-Za-z0-9]{12,}-(legacy|current|transferred)$', default: 'https://registry.example.org/chips/europe/netherlands/amsterdam/registered/by/the/city/veterinary/office/9f3a7c1e', description: The identifier issued by the authority that registered the chip }\n    NewPet:",
  )
  return s
}

/** the comparison v2.0.0 → v2.1.0 */
export async function longValues() {
  const before = await v2()
  return {
    before: { text: before, name: 'pets-v2.0.0.yaml' },
    after: { text: longer(before), name: 'pets-v2.1.0.yaml' },
    labels: ['v2.0.0', 'v2.1.0'] as [string, string],
  }
}
