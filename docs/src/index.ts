import { Logger } from '@milkdown/dev/logger'
import { Workspace } from '@milkdown/dev/workspace'
import { ensureDirSync } from 'fs-extra/esm'
import { readdirSync } from 'node:fs'
import { writeFile, copyFile, readFile } from 'node:fs/promises'
import { resolve, parse } from 'node:path'
import { URL, fileURLToPath } from 'node:url'

import { gather } from './getdocs'
import { checkTemplate, renderTemplate } from './render'

const logger = new Logger('docs')
const workspace = new Workspace()

const __dirname = fileURLToPath(new URL('.', import.meta.url))
const apiDir = resolve(__dirname, '..', 'api')
const apiOutDir = resolve(__dirname, '..', 'lib')

ensureDirSync(apiOutDir)

const logError = (error: unknown) => {
  if (error instanceof Error) {
    logger.error(error.message)
    if (error.stack) {
      logger.error(error.stack)
    }
    return
  }

  logger.error(String(error))
}

const write = readdirSync(apiDir)
  .filter((dir) => dir !== '.DS_Store')
  .map((pathname) => parse(pathname).name)
  .map(async (name): Promise<boolean> => {
    const main = resolve(apiDir, `${name}.md`)
    const out = resolve(apiOutDir, `${name}.md`)

    try {
      const packageInfo = workspace.getPackage('@milkdown/' + name)
      const root = packageInfo.path.join('src', 'index.ts')
      logger.log(`Building module: @milkdown/${name}...`)
      try {
        const items = gather({ filename: root.value })
        const template = await readFile(main, 'utf-8')
        // Each export must have one place in the template. If not, the page
        // is not complete, so we stop the build.
        const problems = checkTemplate(template, items)
        if (problems.length > 0) {
          logger.error(`Build module: @milkdown/${name} failed.`)
          problems.forEach((problem) => logger.error(`  ${problem}`))
          return false
        }
        await writeFile(out, renderTemplate(template, items))
        logger.info(`Build module: @milkdown/${name} finished.`)
        return true
      } catch (error) {
        logger.error(`Build module: @milkdown/${name} failed.`)
        logError(error)
        return false
      }
    } catch {
      // copy the main file to out
      logger.log(`Copying module: @milkdown/${name}...`)
      try {
        await copyFile(main, out)
        logger.info(`Copy module: @milkdown/${name} finished.`)
        return true
      } catch (error) {
        logger.error(`Copy module: @milkdown/${name} failed.`)
        logError(error)
        return false
      }
    }
  })

Promise.all(write)
  .then((results) => {
    const failed = results.filter((ok) => !ok).length
    if (failed > 0) {
      logger.error(`Build api failed: ${failed} module(s) could not be built.`)
      process.exitCode = 1
      return
    }
    logger.info('Build api done.')
  })
  .catch((error) => {
    logError(error)
    process.exitCode = 1
  })
