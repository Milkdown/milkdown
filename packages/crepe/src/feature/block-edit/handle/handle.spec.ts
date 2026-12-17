import '@testing-library/jest-dom/vitest'
import type * as BlockModule from '@milkdown/kit/plugin/block'
import type { ActiveNode, BlockProvider } from '@milkdown/kit/plugin/block'

import { editorViewCtx } from '@milkdown/kit/core'
import { blockConfig } from '@milkdown/kit/plugin/block'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createApp } from 'vue'

import type { BlockEditFeatureConfig } from '../index'

import { Crepe } from '../../../core'
import { BlockHandle } from './component'

const providers = vi.hoisted(() => [] as BlockProvider[])

vi.mock('@milkdown/kit/plugin/block', async (importOriginal) => {
  const mod = await importOriginal<typeof BlockModule>()
  class RecordedBlockProvider extends mod.BlockProvider {
    constructor(...args: ConstructorParameters<typeof mod.BlockProvider>) {
      super(...args)
      providers.push(this)
    }
  }
  return { ...mod, BlockProvider: RecordedBlockProvider }
})

function getHandle() {
  return document.body.querySelector<HTMLElement>('.milkdown-block-handle')
}

function wait(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

async function create(blockEdit?: BlockEditFeatureConfig) {
  providers.length = 0
  const crepe = new Crepe({
    defaultValue: 'Hello',
    featureConfigs: { [Crepe.Feature.BlockEdit]: blockEdit },
  })
  await crepe.create()
  // The provider joins the document on the next frame.
  await wait(50)
  const view = crepe.editor.ctx.get(editorViewCtx)
  const provider = providers.at(-1)!
  const active: ActiveNode = {
    $pos: view.state.doc.resolve(0),
    node: view.state.doc.firstChild!,
    el: view.dom.firstElementChild as HTMLElement,
  }
  return { crepe, view, provider, active }
}

describe('block handle', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  test('is mounted when it is first shown', async () => {
    const { crepe, provider, active } = await create()

    expect(getHandle()).toBeEmptyDOMElement()

    provider.show(active)
    expect(getHandle()?.querySelectorAll('.operation-item')).toHaveLength(2)

    // Shown again, it keeps the same content.
    const first = getHandle()?.firstElementChild
    provider.show(active)
    expect(getHandle()?.firstElementChild).toBe(first)

    await crepe.destroy()
    expect(getHandle()).toBeNull()
  })

  test('can be destroyed before it is ever shown', async () => {
    const { crepe } = await create()

    expect(getHandle()).toBeEmptyDOMElement()
    await crepe.destroy()
    expect(getHandle()).toBeNull()
  })

  test('leaves an inline formula to its block', async () => {
    const crepe = new Crepe({ defaultValue: 'Hello $x$ world' })
    await crepe.create()
    const { ctx } = crepe.editor
    const { doc } = ctx.get(editorViewCtx).state
    const { filterNodes } = ctx.get(blockConfig.key)

    let formula = -1
    doc.descendants((node, pos) => {
      if (node.type.name === 'math_inline') formula = pos
    })
    expect(formula).toBeGreaterThan(0)

    // The pointer is on the formula: the lookup has to move to the paragraph.
    expect(filterNodes(doc.resolve(formula), doc.nodeAt(formula)!)).toBe(false)
    expect(filterNodes(doc.resolve(0), doc.firstChild!)).toBe(true)

    await crepe.destroy()
  })

  test('marks the handle of a read-only editor', async () => {
    const { crepe, provider, active } = await create()

    provider.show(active)
    expect(getHandle()).toHaveAttribute('data-readonly', 'false')

    crepe.setReadonly(true)
    expect(getHandle()).toHaveAttribute('data-readonly', 'true')

    await crepe.destroy()
  })

  test('adds no block to a read-only editor', async () => {
    const { crepe, view, provider, active } = await create()
    provider.show(active)
    crepe.setReadonly(true)
    const before = view.state.doc

    const add = getHandle()!.querySelector('.operation-item.add')!
    add.dispatchEvent(new Event('pointerup', { bubbles: true }))

    expect(view.state.doc.eq(before)).toBe(true)
    await crepe.destroy()
  })

  test('names the add button, and takes the name from the config', async () => {
    const { crepe, provider, active } = await create()
    provider.show(active)
    const add = getHandle()!.querySelector('.operation-item.add')!
    expect(add).toHaveAttribute('aria-label', 'Add block')
    expect(add).toHaveAttribute('title', 'Add block')
    await crepe.destroy()
    document.body.replaceChildren()

    const localized = await create({ handleAddLabel: 'Insert block' })
    localized.provider.show(localized.active)
    expect(getHandle()!.querySelector('.operation-item.add')).toHaveAttribute(
      'aria-label',
      'Insert block'
    )
    await localized.crepe.destroy()
  })

  test('the add button runs once on a click that no pointer made, and once on a pointer click', () => {
    const onAdd = vi.fn()
    const root = document.createElement('div')
    const app = createApp(BlockHandle, {
      onAdd,
      addIcon: '',
      addLabel: 'Add block',
      handleIcon: '',
    })
    app.mount(root)
    const add = root.querySelector('.operation-item.add')!

    // A pointer: `pointerup` adds the block, and its click adds none.
    add.dispatchEvent(new Event('pointerup', { bubbles: true }))
    add.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    expect(onAdd).toHaveBeenCalledTimes(1)

    // A screen reader: a click alone.
    add.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }))
    expect(onAdd).toHaveBeenCalledTimes(2)
    app.unmount()
  })

  test('passes `handleInReadonly` to the block plugin', async () => {
    const crepe = new Crepe({
      defaultValue: 'Hello',
      featureConfigs: {
        [Crepe.Feature.BlockEdit]: { handleInReadonly: true },
      },
    })
    await crepe.create()

    expect(crepe.editor.ctx.get(blockConfig.key).showInReadonly).toBe(true)
    await crepe.destroy()
  })
})
