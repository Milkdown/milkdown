import type { Ctx } from '@milkdown/ctx'

import { editorViewCtx } from '@milkdown/core'
import { Schema } from '@milkdown/prose/model'
import { EditorState } from '@milkdown/prose/state'
import { EditorView } from '@milkdown/prose/view'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ActiveNode } from '../types'

import { blockConfig, defaultNodeFilter } from '../block-config'
import { BlockService } from '../block-service'

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*', toDOM: () => ['p', 0] },
    text: { group: 'inline' },
  },
})

let view: EditorView
let place: HTMLElement
let editable: boolean
let showInReadonly: boolean | undefined
let service: BlockService
let shown: ActiveNode | null

// The lookup for a pointer move runs on the next frame.
async function hover() {
  service.mousemoveCallback(view, { clientY: 0 } as MouseEvent)
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
}

beforeEach(() => {
  editable = false
  showInReadonly = undefined
  shown = null
  place = document.body.appendChild(document.createElement('div'))
  view = new EditorView(place, {
    editable: () => editable,
    state: EditorState.create({
      doc: schema.nodes.doc!.create(null, [
        schema.nodes.paragraph!.create(null, schema.text('first')),
      ]),
    }),
  })

  // JSDOM cannot hit-test.
  vi.spyOn(document, 'elementFromPoint').mockImplementation(() => view.dom)
  view.posAtCoords = () => ({ pos: 1, inside: 0, affinity: 0 })

  service = new BlockService()
  const ctx = {
    get: (slice: unknown) => {
      if (slice === editorViewCtx) return view
      if (slice === blockConfig.key)
        return { filterNodes: defaultNodeFilter, showInReadonly }
      throw new Error('unexpected slice')
    },
  } as unknown as Ctx
  service.bind(
    ctx,
    (message) => (shown = message.type === 'show' ? message.active : null)
  )
})

afterEach(() => {
  service.unBind()
  view.destroy()
  place.remove()
  vi.restoreAllMocks()
})

describe('block service in a read-only editor', () => {
  it('shows no handle by default', async () => {
    await hover()
    expect(shown).toBeNull()
  })

  it('shows the handle with `showInReadonly`', async () => {
    showInReadonly = true
    await hover()
    expect(shown?.node.textContent).toBe('first')
  })

  it('shows the handle of an editable editor without the option', async () => {
    editable = true
    view.setProps({})
    await hover()
    expect(shown?.node.textContent).toBe('first')
  })
})
