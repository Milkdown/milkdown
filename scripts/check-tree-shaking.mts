import { Logger } from '@milkdown/dev/logger'
import { Workspace } from '@milkdown/dev/workspace'
import { build } from 'esbuild'
import { statSync } from 'node:fs'

// Bundle one export of a built package and check that the rest of the package
// is gone. Every plugin is defined by a call at the top level of a module, so
// this fails as soon as a bundler has to keep those calls. Run it after
// `pnpm build`.
const probes = [
  {
    name: '@milkdown/preset-commonmark',
    pick: 'paragraphSchema',
    // The paragraph module also defines a command and a keymap.
    absent: ['$command(', '$useKeymap(', '$inputRule('],
  },
  {
    name: '@milkdown/preset-gfm',
    pick: 'strikethroughSchema',
    absent: ['$command(', '$useKeymap(', '$inputRule(', '$prose('],
  },
]

// A single schema should be a small part of its preset.
const maxShare = 0.25

const logger = new Logger('Tree shaking')
const workspace = new Workspace()

let failed = false
for (const { name, pick, absent } of probes) {
  const pkg = workspace.packages.find((item) => item.name === name)!
  const entry = pkg.libPath.join('index.js').value

  const result = await build({
    stdin: {
      contents: `import { ${pick} } from ${JSON.stringify(entry)}\nexport default ${pick}`,
      resolveDir: pkg.path.value,
    },
    bundle: true,
    write: false,
    format: 'esm',
    packages: 'external',
    logLevel: 'silent',
  })
  const code = result.outputFiles[0]!.text

  const kept = absent.filter((text) => code.includes(text))
  const share = code.length / statSync(entry).size
  const summary = `${pick} takes ${(share * 100).toFixed(1)}% of ${name}`

  if (kept.length || share > maxShare) {
    failed = true
    logger.error(`fail  ${summary}`)
    if (kept.length) logger.error(`      still has: ${kept.join(', ')}`)
  } else {
    logger.success(`ok    ${summary}`)
  }
}

if (failed) process.exit(1)
