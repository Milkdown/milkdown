import type { Plugin } from 'rollup'

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { esbuild } from '../rollup'

let root: string

function write(path: string, content: string) {
  writeFileSync(join(root, path), content)
}

function resolveId(plugin: Plugin, id: string, importer?: string) {
  const hook = plugin.resolveId as (
    id: string,
    importer: string | undefined
  ) => string | null
  return hook(id, importer)
}

async function transform(plugin: Plugin, code: string, id: string) {
  const hook = plugin.transform as (
    this: unknown,
    code: string,
    id: string
  ) => Promise<{ code: string; map: string | null } | null>
  return hook.call({ warn: vi.fn() }, code, id)
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'milkdown-rollup-esbuild-'))
  mkdirSync(join(root, 'dir'))
  write(
    'tsconfig.json',
    JSON.stringify({
      compilerOptions: {
        target: 'ES2018',
        jsx: 'react',
        jsxFactory: 'h',
        jsxFragmentFactory: 'Fragment',
      },
    })
  )
  write('a.ts', '')
  write('b.tsx', '')
  write('dir/index.ts', '')
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('esbuild', () => {
  const importer = () => join(root, 'main.ts')

  it('resolves a relative import without an extension', () => {
    const plugin = esbuild()
    expect(resolveId(plugin, './a', importer())).toBe(join(root, 'a.ts'))
    expect(resolveId(plugin, './b', importer())).toBe(join(root, 'b.tsx'))
  })

  it('resolves a `.js` import to a `.ts` file', () => {
    expect(resolveId(esbuild(), './a.js', importer())).toBe(join(root, 'a.ts'))
  })

  it('resolves a directory to its index file', () => {
    expect(resolveId(esbuild(), './dir', importer())).toBe(
      join(root, 'dir/index.ts')
    )
  })

  it('does not resolve a bare import or an entry', () => {
    const plugin = esbuild()
    expect(resolveId(plugin, 'esbuild', importer())).toBeNull()
    expect(resolveId(plugin, './a')).toBeNull()
    expect(resolveId(plugin, './missing', importer())).toBeNull()
  })

  it('removes types and gives a source map', async () => {
    const result = await transform(
      esbuild(),
      'export const a: number = 1',
      join(root, 'a.ts')
    )
    expect(result?.code).toBe('export const a = 1;\n')
    expect(result?.map).toContain('"mappings"')
  })

  it('uses the nearest tsconfig.json', async () => {
    const plugin = esbuild({ target: 'es2018' })
    const jsx = await transform(
      plugin,
      'export const a = <div />',
      join(root, 'b.tsx')
    )
    expect(jsx?.code).toContain('h("div"')

    // `useDefineForClassFields` is false for `target: ES2018`, so the field
    // becomes an assignment in the constructor.
    const field = await transform(
      plugin,
      'export class A { a = 1 }',
      join(root, 'a.ts')
    )
    expect(field?.code).toContain('this.a = 1')
  })

  it('skips other files', async () => {
    const plugin = esbuild()
    expect(await transform(plugin, '{}', join(root, 'a.json'))).toBeNull()
    expect(await transform(plugin, '', '\0virtual.ts')).toBeNull()
    expect(
      await transform(plugin, '', join(root, 'node_modules/x/index.ts'))
    ).toBeNull()
  })
})
