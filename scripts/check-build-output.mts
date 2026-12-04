import { Logger } from '@milkdown/dev/logger'
import { Workspace } from '@milkdown/dev/workspace'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

// The build rewrites how plugins are defined so that bundlers can drop them
// (see `dev/src/pure.ts`), and the unit tests only run the sources. This loads
// the sources and the build of each package side by side and checks that both
// export the same names and label every plugin the same way. Run it after
// `pnpm build`.

// Packages whose sources cannot load in plain Node.
const skipped = new Map([['@milkdown/theme-nord', 'imports a style sheet']])

// The root entry of a package: in the sources, and as it is published.
function entries(packageJson: Record<string, any>) {
  const root = (exports: Record<string, any> | undefined) => {
    const entry = exports?.['.']
    return (typeof entry === 'string' ? entry : entry?.import) as string
  }
  return {
    source: root(packageJson.exports),
    built: root(packageJson.publishConfig?.exports),
  }
}

type Labels = [path: string, meta: unknown][]

// Every `meta` reachable from an export, with the path that leads to it.
function labels(value: unknown, path = '', seen = new Set<unknown>()): Labels {
  const isObject = typeof value === 'object' || typeof value === 'function'
  if (!value || !isObject || seen.has(value)) return []
  if (path.split('.').length > 4) return []
  seen.add(value)

  const record = value as Record<string, unknown>
  const own: Labels = 'meta' in record ? [[path, record.meta]] : []
  const nested = Object.keys(record)
    .filter((key) => key !== 'meta')
    .flatMap((key) => labels(record[key], `${path}.${key}`, seen))

  return [...own, ...nested]
}

const logger = new Logger('Build output')
const packages = new Workspace().packages.filter(
  (pkg) => !pkg.packageJson.private && pkg.isTsProject
)

let failed = false
for (const pkg of packages) {
  const reason = skipped.get(pkg.name)
  if (reason) {
    logger.info(`skip  ${pkg.name} (${reason})`)
    continue
  }

  const load = (file: string) =>
    import(pathToFileURL(pkg.join(file).value).href) as Promise<
      Record<string, unknown>
    >
  const entry = entries(pkg.packageJson)
  const source = await load(entry.source)
  const built = await load(entry.built)

  const problems: string[] = []
  const names = Object.keys(source).sort()
  if (!isDeepStrictEqual(names, Object.keys(built).sort()))
    problems.push('the exported names differ')

  let count = 0
  for (const name of names) {
    const expected = labels(source[name])
    count += expected.length
    if (!isDeepStrictEqual(expected, labels(built[name])))
      problems.push(`the meta of ${name} differs`)
  }

  if (problems.length) {
    failed = true
    logger.error(`fail  ${pkg.name}`)
    for (const problem of problems) logger.error(`      ${problem}`)
  } else {
    logger.success(`ok    ${pkg.name} (${count} metas)`)
  }
}

if (failed) process.exit(1)
