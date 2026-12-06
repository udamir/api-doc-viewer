import fs from 'node:fs'
import type { StorybookConfig } from '@storybook/html-vite'

/**
 * Local, third-party material (private/, gitignored: see private/tbapi/README.md) is never in a build unless asked for
 * with AV_PRIVATE=1, and only when it is there. A build made that way must not be published; the UI suite skips its
 * stories.
 */
const PRIVATE = process.env.AV_PRIVATE === '1' && fs.existsSync(new URL('../private/tbapi/tbapi.json', import.meta.url))

const config: StorybookConfig = {
  stories: ['../stories/**/*.stories.ts', ...(PRIVATE ? ['../private/*/stories/*.stories.ts'] : [])],
  framework: { name: '@storybook/html-vite', options: {} },
  core: { disableTelemetry: true },
  storySorts: [{ order: ['Overview', 'Components', 'Shells', 'JSON Schema', 'OpenAPI', 'AsyncAPI', 'GraphQL', 'Protobuf', 'Edge cases', 'Whole operation', 'Real documents', 'E2E'] }],
}
export default config
