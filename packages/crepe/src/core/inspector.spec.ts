import type { MilkdownPlugin } from '@milkdown/kit/ctx'

import { Editor } from '@milkdown/kit/core'
import { expect, onTestFinished, test } from 'vitest'

import { CrepeFeature } from '../feature'
import { loadFeature } from '../feature/loader'
import { CrepeBuilder } from './builder'

test('every plugin of a feature has metadata for the inspector', () => {
  const editor = Editor.make()
  const plugins: MilkdownPlugin[] = []
  const use = editor.use
  Object.assign(editor, {
    use: (input: MilkdownPlugin | readonly MilkdownPlugin[]) => {
      plugins.push(...[input].flat())
      return use(input)
    },
  })

  Object.values(CrepeFeature).forEach((feature) => {
    loadFeature(feature, editor)
  })

  expect(plugins.length).toBeGreaterThan(0)
  const missing = plugins.filter((plugin) => !plugin.meta)
  expect(missing).toEqual([])

  // A consumer reads the kind, the target and the package. It does not
  // parse the name.
  const incomplete = plugins
    .filter(
      (plugin) =>
        !plugin.meta?.kind || !plugin.meta.target || !plugin.meta.package
    )
    .map((plugin) => plugin.meta?.displayName)
  expect(incomplete).toEqual([])
})

test('the inspector tells the plugin that tracks a creation', async () => {
  const builder = new CrepeBuilder()
  onTestFinished(async () => {
    await builder.destroy()
  })
  builder.editor.enableInspector()
  await builder.create()

  const names = builder.editor
    .inspect()
    .map((telemetry) => telemetry.metadata.displayName)
  expect(names).toContain('TrackCreation')
  expect(names).toContain('Keymap')
})
