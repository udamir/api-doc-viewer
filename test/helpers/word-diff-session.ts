// A comparison with replaced descriptions, for the word diff tests of the shells (api-viewer-next#004).
export const OLD_PETS = 'Returns the list of pets owned by the current user.'
export const NEW_PETS = 'Returns the list of pets owned by the authenticated user.'
export const OLD_ORDERS = 'Returns the list of orders placed by the current customer.'
export const NEW_ORDERS = 'Returns the list of orders placed by the authenticated customer.'

/** two operations, each with a description; `GET /pets` and `GET /orders` */
export const shop = (pets: string, orders: string) => ({
  openapi: '3.1.0',
  info: { title: 'Shop', version: '1' },
  paths: {
    '/pets': { get: { summary: 'List pets', description: pets, responses: { '200': { description: 'ok' } } } },
    '/orders': { get: { summary: 'List orders', description: orders, responses: { '200': { description: 'ok' } } } },
  },
})
/** the comparison input of createSession */
export const compared = () => ({ before: { document: shop(OLD_PETS, OLD_ORDERS) }, after: { document: shop(NEW_PETS, NEW_ORDERS) } })
