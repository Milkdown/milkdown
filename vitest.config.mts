import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      'packages/**/*/vitest.config.ts',
      'dev/vitest.config.ts',
      'docs/vitest.config.ts',
    ],
  },
})
