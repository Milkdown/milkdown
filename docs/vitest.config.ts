import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    name: '@milkdown/docs',
    environment: 'node',
    include: ['src/**/*.spec.ts'],
  },
})
