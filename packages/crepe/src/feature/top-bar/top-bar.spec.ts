import '@testing-library/jest-dom/vitest'
import { editorViewCtx } from '@milkdown/kit/core'
import { describe, expect, test } from 'vitest'
import { nextTick } from 'vue'

import type { Crepe } from '../../core'

import { createCrepe } from '../../__test__/create-crepe'
import { CrepeFeature } from '../index'

function topBarItems(crepe: Crepe) {
  const view = crepe.editor.ctx.get(editorViewCtx)
  const root = view.dom.parentElement!
  return root.querySelectorAll('.milkdown-top-bar .top-bar-item')
}

function createWithTopBar() {
  return createCrepe({ features: { [CrepeFeature.TopBar]: true } })
}

describe('top bar and readonly mode', () => {
  test('show the items in an editable editor', async () => {
    const crepe = createWithTopBar()
    await crepe.create()
    await nextTick()

    expect(topBarItems(crepe).length).toBeGreaterThan(0)
  })

  // A render in readonly mode returned early and lost its subscription.
  test('show the items after a readonly round trip', async () => {
    const crepe = createWithTopBar()
    await crepe.create()
    crepe.setReadonly(true)
    await nextTick()
    expect(topBarItems(crepe)).toHaveLength(0)

    crepe.setReadonly(false)
    await nextTick()

    expect(topBarItems(crepe).length).toBeGreaterThan(0)
  })
})

describe('top bar and the format at the selection', () => {
  // The buttons in the order of the default groups.
  const BOLD = 0
  const CODE = 3
  const BULLET_LIST = 4
  const ORDERED_LIST = 5
  const TASK_LIST = 6

  async function press(crepe: Crepe, index: number) {
    topBarItems(crepe)[index]!.dispatchEvent(
      new Event('pointerdown', { bubbles: true, cancelable: true })
    )
    await nextTick()
  }

  function activeItems(crepe: Crepe) {
    return Array.from(topBarItems(crepe), (item, index) =>
      item.classList.contains('active') ? index : -1
    ).filter((index) => index >= 0)
  }

  test('toggle a list and show which list is active', async () => {
    const crepe = createCrepe({
      features: { [CrepeFeature.TopBar]: true },
      defaultValue: 'text',
    })
    await crepe.create()
    await nextTick()
    expect(activeItems(crepe)).toEqual([])

    await press(crepe, BULLET_LIST)
    expect(crepe.getMarkdown()).toBe('* text\n')
    expect(activeItems(crepe)).toEqual([BULLET_LIST])

    // Another list turns the list. It does not nest a list in the list.
    await press(crepe, ORDERED_LIST)
    expect(crepe.getMarkdown()).toBe('1. text\n')
    expect(activeItems(crepe)).toEqual([ORDERED_LIST])

    await press(crepe, TASK_LIST)
    expect(crepe.getMarkdown()).toBe('1. [ ] text\n')
    expect(activeItems(crepe)).toEqual([TASK_LIST])

    await press(crepe, TASK_LIST)
    expect(crepe.getMarkdown()).toBe('text\n')
    expect(activeItems(crepe)).toEqual([])
  })

  test('show a mark that waits for the next character', async () => {
    const crepe = createCrepe({
      features: { [CrepeFeature.TopBar]: true },
      defaultValue: 'text',
    })
    await crepe.create()
    await nextTick()

    await press(crepe, BOLD)
    expect(activeItems(crepe)).toEqual([BOLD])

    await press(crepe, CODE)
    expect(activeItems(crepe)).toEqual([CODE])
  })
})
