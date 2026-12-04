import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { Logger } from './logger'
import { Workspace } from './workspace'

// A relative specifier in `from '…'`, `import('…')` or `import '…'`.
const specifierPattern =
  /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}(?:\/[^'"]*)?)\2/g

// A bare `import './style.css'`, which says nothing about types and has no
// declaration to resolve to.
const styleImportPattern = /^import\s+(['"])\.{1,2}\/[^'"]+\.css\1;?\r?\n/gm

/// Give every relative specifier in a declaration file the extension that
/// Node's ESM resolution requires. `tsc` copies specifiers as written, and the
/// sources leave the extension out, which only bundler resolution can read.
/// Imports of style sheets are dropped.
export function addDeclarationExtensions(
  code: string,
  dir: string,
  exists: (path: string) => boolean = existsSync
): string {
  return code
    .replace(styleImportPattern, '')
    .replace(
      specifierPattern,
      (match, head: string, quote: string, specifier: string) => {
        const target = resolve(dir, specifier)
        const bare = specifier.replace(/\/$/, '')

        let next: string | undefined
        if (exists(`${target}.d.ts`)) next = `${bare}.js`
        else if (exists(join(target, 'index.d.ts'))) next = `${bare}/index.js`

        return next ? `${head}${quote}${next}${quote}` : match
      }
    )
}

function declarationFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory())
      return entry.name === 'node_modules' ? [] : declarationFiles(path)
    return entry.name.endsWith('.d.ts') ? [path] : []
  })
}

/// Rewrite the declarations that `tsc -b` emitted for every package.
/// Running it again changes nothing.
export function fixDeclarations() {
  const logger = new Logger('Declarations')
  const workspace = new Workspace()

  let changed = 0
  for (const pkg of workspace.packages) {
    if (!pkg.isTsProject || !pkg.libPath.exists()) continue

    for (const file of declarationFiles(pkg.libPath.value)) {
      const code = readFileSync(file, 'utf-8')
      const next = addDeclarationExtensions(code, dirname(file))
      if (next === code) continue

      writeFileSync(file, next)
      changed += 1
    }
  }

  logger.info(`Added extensions to the imports of ${changed} files`)
}
