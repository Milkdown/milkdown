import { expect, test } from 'vitest'

import { tooltipFactory } from '../tooltip-plugin'

test('the plugin key is known before an editor loads the plugin', () => {
  const first = tooltipFactory('TEST')
  const second = tooltipFactory('TEST')

  expect(first.pluginKey()).toBe(first.pluginKey())
  expect(first.pluginKey()).not.toBe(second.pluginKey())
})
