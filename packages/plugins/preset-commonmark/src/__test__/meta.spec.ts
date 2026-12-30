import { PluginKind } from '@milkdown/utils'
import { expect, test } from 'vitest'

import { commonmark } from '..'

const plugins = commonmark.flat()

test('every plugin of the preset has a package, a group, a kind and a target', () => {
  expect(plugins.length).toBeGreaterThan(0)
  const incomplete = plugins
    .filter(
      (plugin) =>
        plugin.meta?.package !== '@milkdown/preset-commonmark' ||
        !plugin.meta.group ||
        !plugin.meta.kind ||
        !plugin.meta.target
    )
    .map((plugin) => plugin.meta?.displayName)
  expect(incomplete).toEqual([])
})

test('every node and mark of the preset has the name of its type as the target', () => {
  const schemas = plugins.filter(
    (plugin) =>
      plugin.meta?.kind === PluginKind.NodeSchema ||
      plugin.meta?.kind === PluginKind.MarkSchema
  )
  expect(schemas.length).toBeGreaterThan(0)
  schemas.forEach((plugin) => {
    expect(plugin.meta?.target).toBe((plugin as unknown as { id: string }).id)
  })
})
