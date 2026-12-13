import { editorViewCtx } from '@milkdown/kit/core'
import {
  mdxComponentsConfig,
  type MdxComponentSpec,
} from '@milkdown/kit/plugin/mdx'
import { TextSelection } from '@milkdown/kit/prose/state'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type {
  BlockEditFeatureConfig,
  SlashMenuRenderContext,
  SlashMenuState,
} from '../index'

import { Crepe } from '../../../core'
import { componentIcon } from '../../../icons'
import { CrepeFeature } from '../../index'
import { getGroups } from './config'
import { menuAPI } from './index'

function wait(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

const Callout: MdxComponentSpec = {
  content: 'block',
  label: 'Callout box',
  icon: '<svg id="callout"></svg>',
  props: { type: { type: 'string', default: 'info' } },
}
const Chart: MdxComponentSpec = {
  content: 'none',
  props: { kind: { type: 'string', default: 'bar' } },
}
const Kbd: MdxComponentSpec = { content: 'inline' }

interface CreateOptions {
  mdx?: boolean
  components?: Record<string, MdxComponentSpec>
  blockEdit?: BlockEditFeatureConfig
  defaultValue?: string
}

/// The editors of one suite. Each one is destroyed after its test. It
/// gives the function that makes an editor.
function useEditors() {
  const editors: Crepe[] = []

  afterEach(async () => {
    await Promise.all(editors.splice(0).map((editor) => editor.destroy()))
    document.body.replaceChildren()
  })

  return async ({
    mdx = true,
    components = { Callout, Chart, Kbd },
    blockEdit,
    defaultValue,
  }: CreateOptions = {}) => {
    const crepe = new Crepe({
      defaultValue,
      features: { [CrepeFeature.Mdx]: mdx },
      featureConfigs: {
        [CrepeFeature.Mdx]: { components },
        [CrepeFeature.BlockEdit]: blockEdit,
      },
    })
    editors.push(crepe)
    await crepe.create()
    return crepe
  }
}

function componentGroup(
  crepe: Crepe,
  config?: BlockEditFeatureConfig,
  filter?: string
) {
  const { groups } = getGroups(filter, config, crepe.editor.ctx)
  return groups.find((group) => group.key === 'component')
}

describe('component group of the slash menu', () => {
  const create = useEditors()

  test('is not there when the MDX feature is off', async () => {
    const crepe = await create({ mdx: false })
    expect(componentGroup(crepe)).toBeUndefined()
  })

  test('is not there when there are no components', async () => {
    const crepe = await create({ components: {} })
    expect(componentGroup(crepe)).toBeUndefined()
  })

  test('lists the components in the order of the config', async () => {
    const crepe = await create()
    const group = componentGroup(crepe)!

    expect(group.label).toBe('Components')
    expect(group.items).toMatchObject([
      { label: 'Callout box', icon: Callout.icon },
      { label: 'Chart', icon: componentIcon },
      { label: 'Kbd', icon: componentIcon },
    ])
    // It comes after the groups of Crepe.
    const { groups } = getGroups(undefined, undefined, crepe.editor.ctx)
    expect(groups.at(-1)?.key).toBe('component')
  })

  test('takes a label, and is hidden with null', async () => {
    const crepe = await create()

    expect(
      componentGroup(crepe, { componentGroup: { label: 'Blocks' } })?.label
    ).toBe('Blocks')
    expect(componentGroup(crepe, { componentGroup: null })).toBeUndefined()
  })

  test('is filtered by the typed text', async () => {
    const crepe = await create()

    expect(componentGroup(crepe, undefined, 'box')?.items).toMatchObject([
      { label: 'Callout box' },
    ])
    expect(componentGroup(crepe, undefined, 'zzz')).toBeUndefined()
  })

  test('can be changed by buildMenu', async () => {
    const crepe = await create()
    const config: BlockEditFeatureConfig = {
      buildMenu: (builder) => {
        builder.getGroup('component').clear()
      },
    }
    const { groups } = getGroups(undefined, config, crepe.editor.ctx)
    expect(groups.find((group) => group.key === 'component')?.items).toEqual([])
  })

  test('sees a component that is added after the editor is created', async () => {
    const crepe = await create({ components: {} })
    crepe.editor.ctx.update(mdxComponentsConfig.key, (prev) => ({
      ...prev,
      components: { Kbd },
    }))
    expect(componentGroup(crepe)?.items).toMatchObject([{ label: 'Kbd' }])
  })
})

describe('running a component item', () => {
  const create = useEditors()

  // Put the caret at the end of the block that starts with a slash, as
  // when the slash is typed, and run the item.
  async function run(defaultValue: string, label: string) {
    const crepe = await create({ defaultValue })
    const view = crepe.editor.ctx.get(editorViewCtx)
    let end = -1
    view.state.doc.descendants((node, pos) => {
      if (node.isTextblock && node.textContent.startsWith('/'))
        end = pos + node.nodeSize - 1
    })
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, end))
    )
    const item = componentGroup(crepe)!.items.find(
      (item) => item.label === label
    )!
    item.onRun!(crepe.editor.ctx)
    const { selection, doc } = view.state
    return { crepe, view, doc, selection }
  }

  test('inserts a component with blocks between the blocks', async () => {
    const { crepe, doc, selection } = await run(
      'before\n\n/Cal\n\nafter\n',
      'Callout box'
    )

    expect(doc.toString()).toBe(
      'doc(paragraph("before"), mdx_jsx_flow(paragraph), paragraph("after"))'
    )
    // The caret is in the paragraph of the component.
    expect(selection.empty).toBe(true)
    expect(selection.$from.parent.type.name).toBe('paragraph')
    expect(selection.$from.node(-1).type.name).toBe('mdx_jsx_flow')
    expect(crepe.getMarkdown()).toBe(
      'before\n\n<Callout type="info">\n  <br />\n</Callout>\n\nafter\n'
    )
  })

  test('leaves no empty paragraph before a component at the start', async () => {
    const { doc, selection } = await run('/Cal\n\nafter\n', 'Callout box')

    expect(doc.toString()).toBe(
      'doc(mdx_jsx_flow(paragraph), paragraph("after"))'
    )
    expect(selection.from).toBe(2)
  })

  test('inserts a component with no content and puts the caret after it', async () => {
    const { crepe, doc, selection } = await run(
      'before\n\n/Ch\n\nafter\n',
      'Chart'
    )

    expect(doc.toString()).toBe(
      'doc(paragraph("before"), mdx_jsx_flow, paragraph("after"))'
    )
    expect(selection.$from.parent.textContent).toBe('after')
    expect(selection.$from.parentOffset).toBe(0)
    expect(crepe.getMarkdown()).toBe(
      'before\n\n<Chart kind="bar" />\n\nafter\n'
    )
  })

  test('adds a paragraph for the caret after a component with no content at the end', async () => {
    const { doc, selection } = await run('before\n\n/Ch\n', 'Chart')

    expect(doc.toString()).toBe(
      'doc(paragraph("before"), mdx_jsx_flow, paragraph)'
    )
    expect(selection.from).toBe(doc.content.size - 1)
  })

  test('inserts an inline component in the line', async () => {
    const { crepe, doc } = await run('before\n\n/Kb\n\nafter\n', 'Kbd')

    expect(doc.toString()).toBe(
      'doc(paragraph("before"), paragraph(mdx_jsx_text), paragraph("after"))'
    )
    expect(crepe.getMarkdown()).toBe('before\n\n<Kbd />\n\nafter\n')
  })
})

describe('component item in the slash menu', () => {
  const create = useEditors()

  test('is run from a typed slash', async () => {
    const states: SlashMenuState[] = []
    let context: SlashMenuRenderContext | undefined
    const crepe = await create({
      blockEdit: {
        renderMenu: (ctx) => {
          context = ctx
          return { update: (state) => states.push(state), destroy: () => {} }
        },
      },
    })
    const view = crepe.editor.ctx.get(editorViewCtx)
    // jsdom cannot focus the contenteditable element.
    vi.spyOn(view, 'hasFocus').mockReturnValue(true)

    view.dispatch(view.state.tr.insertText('/callout'))
    await wait(50)
    const state = states.at(-1)!
    expect(state).toMatchObject({ show: true, filter: 'callout', size: 1 })
    const item = state.groups[0]!.items[0]!
    expect(item).toMatchObject({ key: 'component-Callout' })

    context!.run(item)
    expect(view.state.doc.firstChild?.type.name).toBe('mdx_jsx_flow')
    expect(view.state.doc.textContent).toBe('')
  })

  test('is there for a component that is added while the menu is closed', async () => {
    const crepe = await create({ components: { Callout } })
    const { ctx } = crepe.editor
    const view = ctx.get(editorViewCtx)
    vi.spyOn(view, 'hasFocus').mockReturnValue(true)
    const labels = () =>
      Array.from(
        document.body.querySelectorAll('.milkdown-slash-menu .menu-group li'),
        (item) => item.textContent?.trim()
      )

    const api = ctx.get(menuAPI.key)
    api.show(view.state.selection.from)
    await wait(50)
    expect(labels()).toContain('Callout box')
    expect(labels()).not.toContain('Chart')

    api.hide()
    await wait(50)
    ctx.update(mdxComponentsConfig.key, (prev) => ({
      ...prev,
      components: { ...prev.components, Chart },
    }))

    api.show(view.state.selection.from)
    await wait(50)
    expect(labels()).toContain('Chart')
  })
})
