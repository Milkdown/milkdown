import '@testing-library/jest-dom/vitest'
import {
  commandsCtx,
  editorViewCtx,
  parserCtx,
  schemaCtx,
  serializerCtx,
} from '@milkdown/kit/core'
import { blockConfig } from '@milkdown/kit/plugin/block'
import {
  acceptAllDiffsCmd,
  acceptDiffChunkCmd,
  clearDiffReviewCmd,
  diffPluginKey,
  rejectDiffChunkCmd,
  startDiffReviewCmd,
} from '@milkdown/kit/plugin/diff'
import {
  endStreamingCmd,
  pushChunkCmd,
  startStreamingCmd,
} from '@milkdown/kit/plugin/streaming'
import { browser } from '@milkdown/kit/prose'
import { undo } from '@milkdown/kit/prose/history'
import {
  AllSelection,
  NodeSelection,
  TextSelection,
} from '@milkdown/kit/prose/state'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { CrepeConfig } from '../../core'
import type { BlockEditFeatureConfig } from '../block-edit'

import { Crepe, CrepeBuilder, useCrepeFeatures } from '../../core'
import { dataObjectIcon } from '../../icons'
import { getGroups } from '../block-edit/menu/config'
import { CrepeFeature, defaultFeatures } from '../index'
import { getGroups as getTopBarGroups } from '../top-bar/config'
import { frontmatter } from './index'

// jsdom has no IntersectionObserver. A view waits for one before it
// mounts its editor, so a stub that never fires keeps the view unmounted.
vi.stubGlobal(
  'IntersectionObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
)

const markdown = '---\ntitle: Hello\ntags: [a, b]\n---\n\n# Hello\n'

/// The editors of one suite. Each one is destroyed after its test. It
/// gives the function that creates an editor.
function useEditors() {
  const editors: CrepeBuilder[] = []

  afterEach(async () => {
    await Promise.all(editors.splice(0).map((editor) => editor.destroy()))
    document.body.replaceChildren()
  })

  return async <T extends CrepeBuilder>(builder: T) => {
    editors.push(builder)
    await builder.create()
    return builder
  }
}

const viewOf = (builder: CrepeBuilder) => builder.editor.ctx.get(editorViewCtx)

const crepeWith = (config: CrepeConfig = {}) => {
  const root = document.createElement('div')
  document.body.append(root)
  return new Crepe({ root, ...config })
}

// Type a text in the editor, so that the input rules run.
function type(builder: CrepeBuilder, text: string) {
  const view = viewOf(builder)
  for (const char of text) {
    const { from, to } = view.state.selection
    const handled = view.someProp('handleTextInput', (f) =>
      f(view, from, to, char, () => view.state.tr.insertText(char, from, to))
    )
    if (!handled) view.dispatch(view.state.tr.insertText(char, from, to))
  }
}

function slashItems(builder: CrepeBuilder, config?: BlockEditFeatureConfig) {
  return getGroups(undefined, config, builder.editor.ctx).groups.flatMap(
    (group) => group.items
  )
}

describe('frontmatter feature', () => {
  const create = useEditors()

  test('is on by default', async () => {
    expect(defaultFeatures[CrepeFeature.Frontmatter]).toBe(true)

    const crepe = await create(crepeWith({ defaultValue: markdown }))
    const { ctx } = crepe.editor
    expect(useCrepeFeatures(ctx).get()).toContain(CrepeFeature.Frontmatter)
    const { doc } = viewOf(crepe).state
    expect(doc.firstChild?.type.name).toBe('frontmatter')
    expect(doc.firstChild?.textContent).toBe('title: Hello\ntags: [a, b]')
    expect(crepe.getMarkdown()).toBe(markdown)
    // The cursor starts in the body.
    expect(viewOf(crepe).state.selection.$from.parent.type.name).toBe('heading')
  })

  test('leaves no trace when it is off', async () => {
    const crepe = await create(
      crepeWith({
        defaultValue: markdown,
        features: { [CrepeFeature.Frontmatter]: false },
      })
    )
    const { ctx } = crepe.editor
    expect(useCrepeFeatures(ctx).get()).not.toContain(CrepeFeature.Frontmatter)
    const schema = ctx.get(schemaCtx)
    expect(schema.nodes.frontmatter).toBeUndefined()
    expect(schema.nodes.doc!.spec.content).toBe('block+')
    // The fences are thematic breaks, as before.
    const { doc } = viewOf(crepe).state
    expect(doc.firstChild?.type.name).toBe('hr')
    expect(crepe.getMarkdown()).not.toContain('---\ntitle')
    expect(slashItems(crepe).map((item) => item.key)).not.toContain(
      'frontmatter'
    )
  })

  test('makes a thematic break of `---` when it is off', async () => {
    const crepe = await create(
      crepeWith({ features: { [CrepeFeature.Frontmatter]: false } })
    )
    type(crepe, '---')
    expect(viewOf(crepe).state.doc.firstChild?.type.name).toBe('hr')
  })

  test('is not in a builder that does not add it', async () => {
    const builder = await create(new CrepeBuilder({ defaultValue: markdown }))
    const schema = builder.editor.ctx.get(schemaCtx)
    expect(schema.nodes.frontmatter).toBeUndefined()

    const withIt = new CrepeBuilder({ defaultValue: markdown })
    withIt.addFeature(frontmatter)
    await create(withIt)
    expect(withIt.getMarkdown()).toBe(markdown)
  })

  test.each([true, false])(
    'writes back the document unchanged, with CodeMirror %s',
    async (codeMirror) => {
      const crepe = await create(
        crepeWith({
          defaultValue: markdown,
          features: {
            [CrepeFeature.CodeMirror]: codeMirror,
            [CrepeFeature.Latex]: codeMirror,
          },
        })
      )
      expect(crepe.getMarkdown()).toBe(markdown)
      const { dom } = viewOf(crepe)
      const frontmatter = dom.querySelector<HTMLElement>(
        '.milkdown-frontmatter'
      )
      expect(frontmatter?.dataset.view).toBe('properties')
      expect(dom.querySelectorAll('.frontmatter-property')).toHaveLength(2)
      expect(dom.querySelector('pre[data-type="frontmatter"]') != null).toBe(
        !codeMirror
      )
    }
  )

  test('reads the formats of its config', async () => {
    const toml = '+++\ntitle = "Hello"\n+++\n\nText\n'
    const crepe = await create(
      crepeWith({
        defaultValue: toml,
        featureConfigs: {
          [CrepeFeature.Frontmatter]: { formats: ['toml', 'yaml'] },
        },
      })
    )
    const { doc } = viewOf(crepe).state
    expect(doc.firstChild?.attrs.format).toBe('toml')
    expect(crepe.getMarkdown()).toBe(toml)

    // Without the config, TOML is text.
    const plain = await create(crepeWith({ defaultValue: toml }))
    expect(viewOf(plain).state.doc.firstChild?.type.name).not.toBe(
      'frontmatter'
    )
  })

  test('makes a frontmatter of `---` at the start', async () => {
    const crepe = await create(crepeWith())
    type(crepe, '---')
    const { state } = viewOf(crepe)
    expect(state.doc.firstChild?.type.name).toBe('frontmatter')
    expect(state.selection.$from.parent.type.name).toBe('frontmatter')
    type(crepe, 'a: 1')
    expect(crepe.getMarkdown()).toBe('---\na: 1\n---\n')
  })

  test('works with the MDX feature', async () => {
    const mdx = '---\ntitle: Hello\n---\n\n# Hello {1 + 1}\n'
    const crepe = await create(
      crepeWith({
        defaultValue: mdx,
        features: { [CrepeFeature.Mdx]: true },
      })
    )
    expect(viewOf(crepe).state.doc.firstChild?.type.name).toBe('frontmatter')
    expect(crepe.getMarkdown()).toBe(mdx)
  })

  test('works in two editors on one page, with and without it', async () => {
    const withIt = await create(crepeWith({ defaultValue: markdown }))
    const without = await create(
      crepeWith({
        defaultValue: markdown,
        features: { [CrepeFeature.Frontmatter]: false },
      })
    )
    expect(viewOf(withIt).state.doc.firstChild?.type.name).toBe('frontmatter')
    expect(viewOf(without).state.doc.firstChild?.type.name).toBe('hr')
    expect(withIt.getMarkdown()).toBe(markdown)

    // An input rule of one editor does not run in the other.
    const a = await create(crepeWith())
    const b = await create(
      crepeWith({ features: { [CrepeFeature.Frontmatter]: false } })
    )
    type(a, '---')
    type(b, '---')
    expect(viewOf(a).state.doc.firstChild?.type.name).toBe('frontmatter')
    expect(viewOf(b).state.doc.firstChild?.type.name).toBe('hr')
  })
})

describe('frontmatter in the slash menu', () => {
  const create = useEditors()

  test('adds a frontmatter, in the advanced group', async () => {
    const crepe = await create(crepeWith({ defaultValue: 'Text\n\n/' }))
    const { groups } = getGroups(undefined, undefined, crepe.editor.ctx)
    const advanced = groups.find((group) => group.key === 'advanced')!
    const item = advanced.items.find((item) => item.key === 'frontmatter')!
    expect(item).toMatchObject({ label: 'Frontmatter', icon: dataObjectIcon })

    const view = viewOf(crepe)
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.atEnd(view.state.doc) as TextSelection
      )
    )
    item.onRun?.(crepe.editor.ctx)
    const { state } = view
    expect(state.doc.firstChild?.type.name).toBe('frontmatter')
    expect(state.selection.$from.parent.type.name).toBe('frontmatter')
    // The empty paragraph of the slash goes away.
    expect(crepe.getMarkdown()).toBe('---\n---\n\nText\n')
  })

  test('keeps the only paragraph of the body', async () => {
    const crepe = await create(crepeWith({ defaultValue: '/' }))
    const view = viewOf(crepe)
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.atEnd(view.state.doc) as TextSelection
      )
    )
    const item = slashItems(crepe).find((item) => item.key === 'frontmatter')!
    item.onRun?.(crepe.editor.ctx)
    expect(viewOf(crepe).state.doc.toString()).toBe(
      'doc(frontmatter, paragraph)'
    )
  })

  // Run the item with the caret at the end of the document.
  async function runAtEnd(defaultValue: string) {
    const crepe = await create(crepeWith({ defaultValue }))
    const view = viewOf(crepe)
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.atEnd(view.state.doc) as TextSelection
      )
    )
    const before = view.state.doc
    slashItems(crepe)
      .find((item) => item.key === 'frontmatter')!
      .onRun?.(crepe.editor.ctx)
    return { crepe, view, before }
  }

  test('is one step of the history', async () => {
    const { crepe, view, before } = await runAtEnd('Text\n\nMore\n\n/front')
    expect(crepe.getMarkdown()).toBe('---\n---\n\nText\n\nMore\n')
    expect(view.state.selection.$from.parent.type.name).toBe('frontmatter')

    undo(view.state, view.dispatch)
    expect(view.state.doc.eq(before)).toBe(true)
    expect(view.state.doc.toString()).toBe(
      'doc(paragraph("Text"), paragraph("More"), paragraph("/front"))'
    )
  })

  test('removes a container that holds only the slash', async () => {
    const quote = await runAtEnd('Text\n\n> /')
    expect(quote.crepe.getMarkdown()).toBe('---\n---\n\nText\n')

    const list = await runAtEnd('- a\n- /')
    expect(list.crepe.getMarkdown()).toBe('---\n---\n\n- a\n')
  })

  test('keeps the cell of a table that holds only the slash', async () => {
    const crepe = await create(
      crepeWith({ defaultValue: '| a | b |\n| - | - |\n| / | c |\n' })
    )
    const view = viewOf(crepe)
    let slash = -1
    view.state.doc.descendants((node, pos) => {
      if (node.isText && node.text === '/') slash = pos + 1
    })
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, slash))
    )
    const cells = () => {
      const counts: number[] = []
      viewOf(crepe).state.doc.descendants((node) => {
        // The row of the body. The header row has another type.
        if (node.type.name === 'table_row') counts.push(node.childCount)
      })
      return counts
    }
    expect(cells()).toEqual([2])
    slashItems(crepe)
      .find((item) => item.key === 'frontmatter')!
      .onRun?.(crepe.editor.ctx)
    expect(viewOf(crepe).state.doc.firstChild?.type.name).toBe('frontmatter')
    expect(cells()).toEqual([2])
    expect(crepe.getMarkdown()).toContain('|   | c |')
  })

  test('does nothing when the document got a frontmatter', async () => {
    const crepe = await create(crepeWith({ defaultValue: 'Text\n\n/' }))
    const view = viewOf(crepe)
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.atEnd(view.state.doc) as TextSelection
      )
    )
    const item = slashItems(crepe).find((item) => item.key === 'frontmatter')!
    const matter = view.state.schema.nodes.frontmatter!.create()
    view.dispatch(view.state.tr.insert(0, matter))
    const before = view.state
    item.onRun?.(crepe.editor.ctx)
    expect(view.state.doc.eq(before.doc)).toBe(true)
    expect(view.state.selection.eq(before.selection)).toBe(true)
  })

  test('removes a quote that is the only block of the body', async () => {
    // The trailing paragraph of the editor comes after the quote, so the
    // body is not empty without the quote.
    const { view } = await runAtEnd('> /')
    expect(view.state.doc.toString()).toBe('doc(frontmatter, paragraph)')
  })

  test('is not there when the document has a frontmatter', async () => {
    const crepe = await create(crepeWith({ defaultValue: markdown }))
    expect(slashItems(crepe).map((item) => item.key)).not.toContain(
      'frontmatter'
    )
  })

  test('takes a label and an icon, and is hidden with null', async () => {
    const crepe = await create(crepeWith())
    const item = slashItems(crepe, {
      advancedGroup: { frontmatter: { label: 'Metadata', icon: '<svg/>' } },
    }).find((item) => item.key === 'frontmatter')
    expect(item).toMatchObject({ label: 'Metadata', icon: '<svg/>' })
    expect(
      slashItems(crepe, { advancedGroup: { frontmatter: null } }).map(
        (item) => item.key
      )
    ).not.toContain('frontmatter')
  })

  test('takes its label from the locale', async () => {
    const crepe = await create(
      crepeWith({ locale: { 'block.frontmatter': 'Document data' } })
    )
    expect(
      slashItems(crepe).find((item) => item.key === 'frontmatter')?.label
    ).toBe('Document data')
  })
})

describe('frontmatter and the block handle', () => {
  const create = useEditors()

  test('has no handle', async () => {
    const crepe = await create(crepeWith({ defaultValue: markdown }))
    const { doc } = viewOf(crepe).state
    const { filterNodes } = crepe.editor.ctx.get(blockConfig.key)
    expect(filterNodes(doc.resolve(0), doc.firstChild!)).toBe(false)
    // The block after it has one.
    const start = doc.firstChild!.nodeSize
    expect(filterNodes(doc.resolve(start), doc.nodeAt(start)!)).toBe(true)
  })
})

describe('frontmatter and the placeholder', () => {
  const create = useEditors()

  const placeholderOf = (builder: CrepeBuilder) =>
    viewOf(builder).dom.querySelector<HTMLElement>('[data-placeholder]')

  test('counts a document with only a frontmatter as empty', async () => {
    const crepe = await create(
      crepeWith({
        defaultValue: '---\na: 1\n---\n',
        featureConfigs: { [CrepeFeature.Placeholder]: { mode: 'doc' } },
      })
    )
    const view = viewOf(crepe)
    expect(view.state.doc.toString()).toBe(
      'doc(frontmatter("a: 1"), paragraph)'
    )
    const placeholder = placeholderOf(crepe)
    expect(placeholder).toBeInTheDocument()
    expect(placeholder?.tagName).toBe('P')
  })

  test('does not count a body with text as empty', async () => {
    const crepe = await create(
      crepeWith({
        defaultValue: '---\na: 1\n---\n\nText\n\n',
        featureConfigs: { [CrepeFeature.Placeholder]: { mode: 'doc' } },
      })
    )
    const view = viewOf(crepe)
    view.dispatch(
      view.state.tr.insert(
        view.state.doc.content.size,
        view.state.schema.nodes.paragraph!.create()
      )
    )
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.atEnd(view.state.doc) as TextSelection
      )
    )
    expect(placeholderOf(crepe)).toBeNull()
  })

  test('is not in an empty frontmatter', async () => {
    const crepe = await create(
      crepeWith({
        defaultValue: '---\n---\n\nText\n',
        features: {
          [CrepeFeature.CodeMirror]: false,
          [CrepeFeature.Latex]: false,
        },
      })
    )
    const view = viewOf(crepe)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 1))
    )
    expect(placeholderOf(crepe)).toBeNull()
  })
})

describe('frontmatter and the menus', () => {
  const create = useEditors()

  const wait = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms))

  // A plain frontmatter, so that the caret can be in it in jsdom.
  const plain = (defaultValue: string, features: CrepeConfig['features']) =>
    crepeWith({
      defaultValue,
      features: {
        [CrepeFeature.CodeMirror]: false,
        [CrepeFeature.Latex]: false,
        ...features,
      },
    })

  test('disables every item of the top bar in the frontmatter', async () => {
    const crepe = await create(
      plain('---\ntitle: Hello\nb: 2\n---\n\nText\n', {
        [CrepeFeature.TopBar]: true,
      })
    )
    const { ctx } = crepe.editor
    const view = viewOf(crepe)
    const items = getTopBarGroups(undefined, ctx).flatMap(
      (group) => group.items
    )
    expect(items.length).toBeGreaterThan(10)
    const selector = items.find((item) => item.key === 'heading-selector')!

    // In the body, the items work.
    expect(items.every((item) => item.disabled?.(ctx) === false)).toBe(true)
    expect(selector.selector?.activeLabel(ctx)).toBe('Paragraph')

    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 3))
    )
    expect(items.every((item) => item.disabled?.(ctx) === true)).toBe(true)
    expect(selector.selector?.activeLabel(ctx)).toBe('Frontmatter')

    // A node selection of the frontmatter counts too.
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 21))
    )
    expect(items.every((item) => item.disabled?.(ctx) === false)).toBe(true)
    view.dispatch(
      view.state.tr.setSelection(NodeSelection.create(view.state.doc, 0))
    )
    expect(items.every((item) => item.disabled?.(ctx) === true)).toBe(true)
    expect(selector.selector?.activeLabel(ctx)).toBe('Frontmatter')
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 3))
    )

    // The rendered buttons are disabled too.
    await wait(50)
    const bar = document.querySelector('.milkdown-top-bar')!
    const buttons = [...bar.querySelectorAll('button')]
    expect(buttons.length).toBeGreaterThan(10)
    expect(buttons.every((button) => button.disabled)).toBe(true)
    expect(crepe.getMarkdown()).toBe('---\ntitle: Hello\nb: 2\n---\n\nText\n')
  })

  test('disables the top bar while the table has the focus', async () => {
    const crepe = await create(
      plain('---\ntitle: Hello\n---\n\nText\n', {
        [CrepeFeature.TopBar]: true,
      })
    )
    const { ctx } = crepe.editor
    const view = viewOf(crepe)
    const items = getTopBarGroups(undefined, ctx).flatMap(
      (group) => group.items
    )
    const bulletList = items.find((item) => item.key === 'bullet-list')!
    const selector = items.find((item) => item.key === 'heading-selector')!
    const button = () =>
      document.querySelector<HTMLButtonElement>(
        '[data-top-bar-item="bullet-list"]'
      )!
    expect(bulletList.disabled?.(ctx)).toBe(false)

    // A click in a field of the table gives it the focus.
    document
      .querySelector<HTMLElement>('.milkdown-frontmatter [data-primary]')!
      .focus()
    expect(bulletList.disabled?.(ctx)).toBe(true)
    expect(selector.selector?.activeLabel(ctx)).toBe('Frontmatter')
    await wait(50)
    expect(button().disabled).toBe(true)

    // A click in the body puts the selection there.
    view.dispatch(
      view.state.tr.setSelection(TextSelection.atEnd(view.state.doc))
    )
    view.focus()
    expect(bulletList.disabled?.(ctx)).toBe(false)
    await wait(50)
    expect(button().disabled).toBe(false)
  })

  test('disables the block items of the top bar for a selection over the frontmatter', async () => {
    const crepe = await create(
      plain('---\na: 1\n---\n\n# head\n\ntext\n', {
        [CrepeFeature.TopBar]: true,
      })
    )
    const { ctx } = crepe.editor
    const view = viewOf(crepe)
    const items = getTopBarGroups(undefined, ctx).flatMap(
      (group) => group.items
    )
    const disabled = () =>
      items.filter((item) => item.disabled?.(ctx)).map((item) => item.key)
    const selector = items.find((item) => item.key === 'heading-selector')!
    const blockItems = [
      'heading-selector',
      'bullet-list',
      'ordered-list',
      'task-list',
      'code-block',
      'quote',
    ]

    // A selection of all: the block items are disabled, the marks are not.
    view.dispatch(view.state.tr.setSelection(new AllSelection(view.state.doc)))
    expect(disabled()).toEqual(blockItems)
    expect(selector.selector?.activeLabel(ctx)).toBe('Frontmatter')

    // A selection from the text of the frontmatter into the body: all
    // items are disabled.
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 3, 10))
    )
    expect(disabled()).toEqual(items.map((item) => item.key))
    expect(selector.selector?.activeLabel(ctx)).toBe('Frontmatter')

    // A selection in the body only: no item is disabled.
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 9, 12))
    )
    expect(disabled()).toEqual([])
    expect(selector.selector?.activeLabel(ctx)).toBe('Heading 1')
  })

  test('shows no toolbar for a selection in the frontmatter', async () => {
    const crepe = await create(plain('---\ntitle: Hello\n---\n\nText\n', {}))
    const view = viewOf(crepe)
    vi.spyOn(view, 'hasFocus').mockReturnValue(true)
    const toolbar = () =>
      document.querySelector<HTMLElement>('.milkdown-toolbar')

    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 6))
    )
    await wait(50)
    expect(toolbar()).toHaveAttribute('data-show', 'false')

    // The body still has it.
    const start = view.state.doc.firstChild!.nodeSize + 1
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.create(view.state.doc, start, start + 4)
      )
    )
    await wait(50)
    expect(toolbar()).toHaveAttribute('data-show', 'true')
  })

  test('opens no slash menu in the frontmatter', async () => {
    const crepe = await create(plain('---\n---\n\nText\n', {}))
    const view = viewOf(crepe)
    vi.spyOn(view, 'hasFocus').mockReturnValue(true)
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 1))
    )
    view.dispatch(view.state.tr.insertText('/'))
    await wait(50)
    expect(view.state.doc.firstChild?.textContent).toBe('/')
    expect(document.querySelector('.milkdown-slash-menu')).toHaveAttribute(
      'data-show',
      'false'
    )
  })
})

describe('frontmatter and the shortcuts of blocks', () => {
  const create = useEditors()
  const source = '---\ntitle: Hello\nb: 2\n---\n\nText\n'

  // Press `Mod-Alt-1`, the shortcut of a heading, as the keymaps get it.
  function pressHeading(builder: CrepeBuilder) {
    const view = viewOf(builder)
    const event = new KeyboardEvent('keydown', {
      key: '1',
      altKey: true,
      ...(browser.mac ? { metaKey: true } : { ctrlKey: true }),
    })
    return view.someProp('handleKeyDown', (f) => f(view, event))
  }

  test.each([true, false])(
    'keep the frontmatter, with CodeMirror %s',
    async (codeMirror) => {
      const error = vi.spyOn(console, 'error')
      const crepe = await create(
        crepeWith({
          defaultValue: source,
          features: {
            [CrepeFeature.CodeMirror]: codeMirror,
            [CrepeFeature.Latex]: codeMirror,
            [CrepeFeature.TopBar]: true,
          },
        })
      )
      const view = viewOf(crepe)
      const { doc } = view.state
      const selections = [
        TextSelection.create(doc, 3),
        NodeSelection.create(doc, 0),
      ]
      for (const selection of selections) {
        view.dispatch(view.state.tr.setSelection(selection))
        expect(pressHeading(crepe)).toBe(true)
        expect(view.state.doc.eq(doc)).toBe(true)
      }

      // The items of the top bar that turn a block into another one do
      // nothing either, also when they run while they are disabled.
      const { ctx } = crepe.editor
      view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, 3)))
      const items = getTopBarGroups(undefined, ctx).flatMap(
        (group) => group.items
      )
      const selector = items.find((item) => item.key === 'heading-selector')!
      selector.selector!.options.forEach((option) => option.onSelect(ctx))
      items.find((item) => item.key === 'code-block')!.onRun?.(ctx)
      expect(view.state.doc.eq(doc)).toBe(true)

      expect(crepe.getMarkdown()).toBe(source)
      expect(error).not.toHaveBeenCalled()
      error.mockRestore()
    }
  )
})

describe('frontmatter and the changes of the AI feature', () => {
  const create = useEditors()
  const source = '---\ntitle: A\n---\n\nBody\n'
  const ai = (defaultValue = source) =>
    crepeWith({ defaultValue, features: { [CrepeFeature.AI]: true } })

  // Above 500 blocks, the diff compares tokens. The change of the
  // frontmatter into a heading is then a replace of the opening token of
  // the node, not a replace of the node.
  const body = Array.from({ length: 520 }, (_, i) => `p${i}`).join('\n\n')
  const large = `---\na: 1\n---\n\n${body}\n`
  const largeNext = `# a: 1\n\n${body}\n`

  // Push the chunks of a stream. The timers are fake, so that each chunk
  // is flushed at once.
  function stream(builder: CrepeBuilder, chunks: string[]) {
    const commands = builder.editor.ctx.get(commandsCtx)
    vi.useFakeTimers()
    try {
      expect(commands.call(startStreamingCmd.key)).toBe(true)
      for (const chunk of chunks) {
        commands.call(pushChunkCmd.key, chunk)
        vi.advanceTimersByTime(200)
      }
    } finally {
      vi.useRealTimers()
    }
  }

  test.each([
    '---\ntitle: B\n---\n\nBody\n',
    '# title: A\n\nBody\n',
    'title: A\n\nBody\n',
  ])('accepts all changes of a diff to %j', async (next) => {
    const crepe = await create(ai())
    const commands = crepe.editor.ctx.get(commandsCtx)
    expect(commands.call(startDiffReviewCmd.key, next)).toBe(true)
    expect(commands.call(acceptAllDiffsCmd.key)).toBe(true)
    commands.call(clearDiffReviewCmd.key)
    expect(crepe.getMarkdown()).toBe(next)
  })

  test('gives the focus back to the editor when an accept removes the frontmatter', async () => {
    const crepe = await create(ai())
    const view = viewOf(crepe)
    const commands = crepe.editor.ctx.get(commandsCtx)
    expect(commands.call(startDiffReviewCmd.key, 'Body\n')).toBe(true)
    const field = document.querySelector<HTMLElement>(
      '.milkdown-frontmatter [data-primary]'
    )!
    field.focus()
    expect(document.activeElement).toBe(field)
    expect(commands.call(acceptAllDiffsCmd.key)).toBe(true)
    expect(view.state.doc.firstChild?.type.name).toBe('paragraph')
    expect(document.activeElement).toBe(view.dom)
    commands.call(clearDiffReviewCmd.key)
    expect(crepe.getMarkdown()).toBe('Body\n')
  })

  test('accepts each change of a diff', async () => {
    const crepe = await create(ai())
    const commands = crepe.editor.ctx.get(commandsCtx)
    const next = '# title: A\n\nBody\n'
    commands.call(startDiffReviewCmd.key, next)
    // The frontmatter is removed, then the heading is added.
    expect(commands.call(acceptDiffChunkCmd.key, 0)).toBe(true)
    expect(commands.call(acceptDiffChunkCmd.key, 0)).toBe(true)
    expect(commands.call(acceptDiffChunkCmd.key, 0)).toBe(false)
    commands.call(clearDiffReviewCmd.key)
    expect(crepe.getMarkdown()).toBe(next)
  })

  test('rejects a change of a diff', async () => {
    const crepe = await create(ai())
    const commands = crepe.editor.ctx.get(commandsCtx)
    commands.call(startDiffReviewCmd.key, '# title: A\n\nBody\n')
    // The reject of the deletion of the frontmatter takes it out of the
    // pending changes. The heading is then the first one.
    expect(commands.call(rejectDiffChunkCmd.key, 0)).toBe(true)
    expect(commands.call(rejectDiffChunkCmd.key, 0)).toBe(true)
    expect(diffPluginKey.getState(viewOf(crepe).state)).toBeNull()
    commands.call(clearDiffReviewCmd.key)
    expect(crepe.getMarkdown()).toBe(source)
  })

  test('accepts each change of a diff on a large document', async () => {
    const crepe = await create(ai(large))
    const commands = crepe.editor.ctx.get(commandsCtx)
    commands.call(startDiffReviewCmd.key, largeNext)
    let count = 0
    while (count < 5 && commands.call(acceptDiffChunkCmd.key, 0)) count++
    expect(count).toBeGreaterThan(0)
    commands.call(clearDiffReviewCmd.key)
    expect(crepe.getMarkdown()).toBe(largeNext)
  })

  test.each([
    [['# title', ': A\n\nBo', 'dy\n'], '# title: A\n\nBody\n'],
    [['---\ntitle: B\n---\n', '\nBody\n'], '---\ntitle: B\n---\n\nBody\n'],
  ])('streams %j over a frontmatter', async (chunks, result) => {
    const crepe = await create(ai())
    stream(crepe, chunks)
    // The flushes of the stream gave the document already.
    expect(crepe.getMarkdown()).toBe(result)
    const commands = crepe.editor.ctx.get(commandsCtx)
    expect(commands.call(endStreamingCmd.key, { diffReview: false })).toBe(true)
    expect(crepe.getMarkdown()).toBe(result)
  })

  test('streams over a frontmatter of a large document', async () => {
    const crepe = await create(ai(large))
    stream(crepe, [largeNext])
    expect(crepe.getMarkdown()).toBe(largeNext)
  })
})

describe('frontmatter and the diff of the AI feature', () => {
  const create = useEditors()

  test('shows a change of the frontmatter as a change of the block', async () => {
    const crepe = await create(
      crepeWith({
        defaultValue: '---\ntitle: A\n---\n\nBody\n',
        features: { [CrepeFeature.AI]: true },
      })
    )
    const view = viewOf(crepe)
    crepe.editor.ctx
      .get(commandsCtx)
      .call(startDiffReviewCmd.key, '---\ntitle: B\n---\n\nBody\n')

    // The view of CodeMirror shows no inline decoration, so the old block
    // is marked as removed, and the new one is a widget.
    const removed = view.dom.querySelector('.milkdown-diff-removed-block')
    expect(removed).not.toBeNull()
    expect(removed?.classList.contains('milkdown-frontmatter')).toBe(true)
    expect(view.dom.querySelector('.milkdown-diff-removed')).toBeNull()
    const added = view.dom.querySelector('.milkdown-diff-added')
    expect(added?.textContent).toContain('title: B')
  })

  // The buttons of the chunks of the review.
  const buttons = (crepe: CrepeBuilder, name: 'accept' | 'reject') =>
    Array.from(
      viewOf(crepe).dom.querySelectorAll<HTMLButtonElement>(
        `.milkdown-diff-controls > .milkdown-diff-${name}`
      )
    )

  // What the parser and the serializer of `crepe` make of `markdown`.
  const meaningOf = (crepe: CrepeBuilder, markdown: string) => {
    const { ctx } = crepe.editor
    return ctx.get(serializerCtx)(ctx.get(parserCtx)(markdown))
  }

  const review = async (original: string, target: string) => {
    const crepe = await create(
      crepeWith({
        defaultValue: original,
        features: { [CrepeFeature.AI]: true },
      })
    )
    crepe.editor.ctx.get(commandsCtx).call(startDiffReviewCmd.key, target)
    return crepe
  }

  // A new frontmatter takes the place of the first blocks. The diff
  // deletes them and inserts the frontmatter after them, where the doc
  // does not allow it. These changes are one chunk.
  const replaced: Array<[string, string]> = [
    ['Old text\n', '---\ntitle: a\n---\n\n# Hello\n\nbody\n'],
    ['A\n\nB\n', '---\nt: 1\n---\n\nB\n'],
    ['# H\n\nA\n', '---\nt: 1\n---\n\nA\n'],
  ]

  test.each(replaced)(
    'accepts a new frontmatter over %j as one chunk',
    async (original, target) => {
      const crepe = await review(original, target)
      expect(buttons(crepe, 'accept')).toHaveLength(1)
      buttons(crepe, 'accept')[0]!.click()
      viewOf(crepe).state.doc.check()
      expect(diffPluginKey.getState(viewOf(crepe).state)).toBeNull()
      expect(viewOf(crepe).state.doc.firstChild?.type.name).toBe('frontmatter')
      expect(crepe.getMarkdown()).toBe(meaningOf(crepe, target))
    }
  )

  test.each(replaced)(
    'rejects a new frontmatter over %j as one chunk',
    async (original, target) => {
      const crepe = await review(original, target)
      buttons(crepe, 'reject')[0]!.click()
      expect(diffPluginKey.getState(viewOf(crepe).state)).toBeNull()
      expect(crepe.getMarkdown()).toBe(original)
    }
  )

  // Pairs with a frontmatter that is added, changed or removed, and a
  // body that changes too.
  const pairs: Array<[string, string]> = [
    ...replaced,
    ['Intro\n\n- a\n- b\n', '---\ntitle: x\n---\n\n## Sub\n\n- a\n- c\n'],
    ['---\ntitle: a\n---\n\nBody\n', '# title: a\n\nBody\n\nEnd\n'],
    ['---\ntitle: a\n---\n\nBody\n', '---\ntitle: b\n---\n\n***\n\nBody\n'],
    ['```js\nx\n```\n\nText\n', '---\nk: v\n---\n\n```js\ny\n```\n'],
  ]

  test.each(pairs)(
    'reviews %j with the buttons in any order',
    async (original, target) => {
      for (let seed = 1; seed <= 6; seed++) {
        for (const mode of ['accept', 'reject', 'mixed'] as const) {
          const crepe = await review(original, target)
          let state = seed
          const next = () => {
            state = (state * 48271) % 2147483647
            return state / 2147483647
          }
          for (let step = 0; ; step++) {
            const accepts = buttons(crepe, 'accept')
            if (accepts.length === 0) break
            expect(step).toBeLessThan(20)
            const index = Math.floor(next() * accepts.length)
            const accept =
              mode === 'accept' || (mode === 'mixed' && next() < 0.5)
            const button = accept
              ? accepts[index]!
              : buttons(crepe, 'reject')[index]!
            button.click()
            viewOf(crepe).state.doc.check()
          }
          expect(diffPluginKey.getState(viewOf(crepe).state)).toBeNull()
          if (mode === 'accept')
            expect(crepe.getMarkdown()).toBe(meaningOf(crepe, target))
          if (mode === 'reject') expect(crepe.getMarkdown()).toBe(original)
        }
      }
    }
  )
})
