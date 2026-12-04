import { Logger } from '@milkdown/dev/logger'
import { Workspace } from '@milkdown/dev/workspace'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Pack every published package the way `pnpm publish` does and check that its
// types resolve under Node's ESM resolution (`moduleResolution: NodeNext`),
// not only under a bundler's. Run it after `pnpm build`.
const logger = new Logger('Types')
const packages = new Workspace().packages.filter(
  (pkg) => !pkg.packageJson.private && pkg.isTsProject
)

// Style sheets have no types to check.
function styleEntrypoints(packageJson: Record<string, any>): string[] {
  const exports = packageJson.publishConfig?.exports ?? packageJson.exports
  return Object.keys(exports ?? {}).filter((key) => key.includes('.css'))
}

const failed: string[] = []
for (const pkg of packages) {
  const dir = mkdtempSync(join(tmpdir(), 'milkdown-types-'))
  try {
    execFileSync('pnpm', ['pack', '--pack-destination', dir], {
      cwd: pkg.path.value,
      stdio: 'ignore',
    })
    const [tarball] = readdirSync(dir)
    const styles = styleEntrypoints(pkg.packageJson)
    execFileSync(
      'pnpm',
      [
        'exec',
        'attw',
        join(dir, tarball!),
        '--profile',
        'esm-only',
        '--format',
        'ascii',
        '--no-emoji',
        ...(styles.length ? ['--exclude-entrypoints', ...styles] : []),
      ],
      { stdio: 'pipe', encoding: 'utf-8' }
    )
    logger.success(`ok    ${pkg.name}`)
  } catch (error) {
    failed.push(pkg.name)
    logger.error(`fail  ${pkg.name}`)
    logger.error(String((error as { stdout?: string }).stdout ?? error))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

if (failed.length) {
  logger.error(`Types do not resolve for: ${failed.join(', ')}`)
  process.exit(1)
}
