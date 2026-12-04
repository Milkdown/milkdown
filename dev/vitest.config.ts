import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: '@milkdown/dev',
    environment: 'node',
    include: ['src/**/*.spec.ts'],
  },
})
