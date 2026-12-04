import '@testing-library/jest-dom/vitest'
import type * as BlockModule from '@milkdown/kit/plugin/block'
import type { ActiveNode, BlockProvider } from '@milkdown/kit/plugin/block'

import { editorViewCtx } from '@milkdown/kit/core'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { Crepe } from '../../../core'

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

async function create() {
  providers.length = 0
  const crepe = new Crepe({ defaultValue: 'Hello' })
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
})
