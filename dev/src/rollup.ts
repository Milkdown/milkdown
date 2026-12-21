// Node loads this file as source, with type stripping, so a package can run
// its rollup config before @milkdown/dev is built. Use only syntax that Node
// can strip, and do not import other files of this package.
import type { Loader, TransformOptions } from 'esbuild'
import type { Plugin } from 'rollup'

import { formatMessages, transform } from 'esbuild'
import { getTsconfig } from 'get-tsconfig'
import { existsSync, statSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'

const loaders: Record<string, Loader> = {
  '.js': 'js',
  '.jsx': 'jsx',
  '.ts': 'ts',
  '.tsx': 'tsx',
}
const extensions = Object.keys(loaders)

// Find the source file for an import path. An import can omit the extension,
// use `.js` for a `.ts` file, or point to a directory with an index file.
function resolveFile(path: string): string | null {
  const base = path.replace(/\.[jt]sx?$/, '')
  for (const ext of extensions) {
    const file = `${base}${ext}`
    if (existsSync(file)) return file
  }
  if (existsSync(path) && statSync(path).isDirectory()) {
    for (const ext of extensions) {
      const file = join(path, `index${ext}`)
      if (existsSync(file)) return file
    }
  }
  return null
}

// Compile TypeScript and JSX with esbuild. Each file uses the compiler
// options of its nearest `tsconfig.json`.
export function esbuild(options: TransformOptions = {}): Plugin {
  const tsconfigCache = new Map()

  return {
    name: 'esbuild',

    resolveId(id, importer) {
      if (!importer || !id.startsWith('.')) return null
      return resolveFile(resolve(dirname(importer), id))
    },

    async transform(code, id) {
      if (id.includes('\0') || id.includes('node_modules')) return null
      const loader = loaders[extname(id)]
      if (!loader) return null

      const result = await transform(code, {
        loader,
        sourcemap: true,
        sourcefile: id,
        tsconfigRaw: getTsconfig(id, 'tsconfig.json', tsconfigCache)?.config,
        ...options,
      })

      if (result.warnings.length > 0) {
        const warnings = await formatMessages(result.warnings, {
          kind: 'warning',
          color: true,
        })
        warnings.forEach((warning) => this.warn(warning))
      }

      return { code: result.code, map: result.map || null }
    },
  }
}
