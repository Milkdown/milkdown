/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

// Vitest gives CSS as empty text, so the files are read from the disk.
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFileSync(resolve(packageRoot, path), 'utf8')

const packageJson = JSON.parse(read('package.json')) as {
  exports: Record<string, unknown>
  publishConfig: { exports: Record<string, unknown> }
}

// The exports of the themes, as `./theme/<name>.css`. The common styles
// are not themes.
const themeExports = (exports: Record<string, unknown>) =>
  Object.entries(exports).flatMap(([key, path]) => {
    const match = /^\.\/theme\/([^/]+)\.css$/.exec(key)
    return match && typeof path === 'string' ? [[match[1]!, path] as const] : []
  })

describe('theme files', () => {
  const themes = themeExports(packageJson.exports)

  test('are all exported', () => {
    expect(themes.map(([name]) => name).sort()).toEqual([
      'classic',
      'classic-dark',
      'frame',
      'frame-dark',
      'nord',
      'nord-dark',
    ])
  })

  test('are exported from the same files after the build', () => {
    const published = themeExports(packageJson.publishConfig.exports)
    expect(
      published.map(([name, path]) => [
        name,
        path.replace(/^\.\/lib\//, './src/'),
      ])
    ).toEqual(themes)
  })

  test.each(themes)(
    '%s applies with no attribute or with its own name',
    (name, path) => {
      const css = read(path)
      // The selector of the only rule, before its first `{`.
      const selector = css.slice(0, css.indexOf('{')).trim()
      expect(selector).toBe(
        [
          '.milkdown:where(:not([data-crepe-theme])),',
          `.milkdown:where([data-crepe-theme='${name}'])`,
        ].join('\n')
      )
      // One rule only, so no other selector can set the variables.
      expect(css.match(/\{/g)).toHaveLength(1)
    }
  )
})
