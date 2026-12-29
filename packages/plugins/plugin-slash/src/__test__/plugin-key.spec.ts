import { expect, test } from 'vitest'

import { slashFactory } from '../slash-plugin'

test('the plugin key is known before an editor loads the plugin', () => {
  const first = slashFactory('TEST')
  const second = slashFactory('TEST')

  expect(first.pluginKey()).toBe(first.pluginKey())
  expect(first.pluginKey()).not.toBe(second.pluginKey())
})
