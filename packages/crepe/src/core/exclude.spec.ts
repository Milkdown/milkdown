import { editorViewCtx, schemaCtx } from '@milkdown/kit/core'
import { Slice } from '@milkdown/kit/prose/model'
import { TextSelection } from '@milkdown/kit/prose/state'
import { describe, expect, it, onTestFinished, vi } from 'vitest'

import type { CrepeFormat } from './format'

import { createCrepe as createEditor } from '../__test__/create-crepe'
import { CrepeFeature } from '../feature'
import { getGroups as getSlashGroups } from '../feature/block-edit/menu/config'
import { table } from '../feature/table'
import { toolbar } from '../feature/toolbar'
import { getGroups as getToolbarGroups } from '../feature/toolbar/config'
import { getGroups as getTopBarGroups } from '../feature/top-bar/config'
import { CrepeBuilder } from './builder'
import { Crepe } from './crepe'
import { useCrepeFeatures } from './slice'

// jsdom has no IntersectionObserver. A code block waits for one before it
// mounts its editor, so a stub that never fires keeps the block unmounted.
vi.stubGlobal(
  'IntersectionObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
)

// Markdown with every format that can be excluded.
const markdown = `# h

a **b** *c* \`d\` [e](f) ~~g~~ ![i](j) <b>k</b> l\\
m[^1] $n$

![o](p)

> q

* r

1. s

- [ ] t

---

\`\`\`js
u
\`\`\`

$$
v
$$

| w | x |
| - | - |
| y | z |

[^1]: note
`

async function createCrepe(config: ConstructorParameters<typeof Crepe>[0]) {
  const crepe = createEditor({
    defaultValue: markdown,
    ...config,
    features: { [CrepeFeature.TopBar]: true, ...config?.features },
  })
  await crepe.create()
  return crepe
}

// The keys of the items that the toolbar, the top bar and the slash menu
// show.
function itemsOf(crepe: CrepeBuilder) {
  const { ctx } = crepe.editor
  const keys = (groups: { items: { key: string }[] }[]) =>
    groups.flatMap((group) => group.items.map((item) => item.key))
  return {
    toolbar: keys(getToolbarGroups(undefined, ctx)),
    topBar: keys(getTopBarGroups(undefined, ctx)),
    slash: keys(getSlashGroups(undefined, undefined, ctx).groups),
  }
}

type Case = Readonly<{
  // The nodes and marks that the format brings.
  types: string[]
  toolbar?: string[]
  topBar?: string[]
  slash?: string[]
  features?: CrepeFeature[]
}>

const cases: Record<CrepeFormat, Case> = {
  Heading: {
    types: ['heading'],
    topBar: ['heading-selector'],
    slash: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
  },
  Blockquote: { types: ['blockquote'], topBar: ['quote'], slash: ['quote'] },
  CodeBlock: {
    types: ['code_block'],
    topBar: ['code-block', 'math'],
    slash: ['code', 'math'],
    toolbar: ['latex'],
    features: [CrepeFeature.CodeMirror, CrepeFeature.Latex],
  },
  Hr: { types: ['hr'], topBar: ['hr'], slash: ['divider'] },
  Image: {
    types: ['image', 'image-block'],
    topBar: ['image'],
    slash: ['image'],
    features: [CrepeFeature.ImageBlock],
  },
  Html: { types: ['html'] },
  Hardbreak: { types: ['hardbreak'] },
  Strong: { types: ['strong'], toolbar: ['bold'], topBar: ['bold'] },
  Emphasis: { types: ['emphasis'], toolbar: ['italic'], topBar: ['italic'] },
  InlineCode: { types: ['inlineCode'], toolbar: ['code'], topBar: ['code'] },
  Link: {
    types: ['link'],
    toolbar: ['link'],
    topBar: ['link'],
    features: [CrepeFeature.LinkTooltip],
  },
  Strikethrough: {
    types: ['strike_through'],
    toolbar: ['strikethrough'],
    topBar: ['strikethrough'],
  },
  Table: {
    types: ['table', 'table_row', 'table_header', 'table_cell'],
    topBar: ['table'],
    slash: ['table'],
    features: [CrepeFeature.Table],
  },
  Footnote: {
    types: ['footnote_definition', 'footnote_reference'],
    toolbar: ['footnote'],
    topBar: ['footnote'],
  },
}

const formats: readonly CrepeFormat[] = Object.keys(cases) as CrepeFormat[]

describe('the exclude option', () => {
  it('has every item and every type with nothing excluded', async () => {
    const crepe = await createCrepe({})
    const schema = crepe.editor.ctx.get(schemaCtx)
    const items = itemsOf(crepe)
    const features = useCrepeFeatures(crepe.editor.ctx).get()
    for (const format of formats) {
      const expected = cases[format]
      for (const type of expected.types)
        expect(schema.nodes[type] ?? schema.marks[type], type).toBeDefined()
      for (const key of expected.toolbar ?? [])
        expect(items.toolbar).toContain(key)
      for (const key of expected.topBar ?? [])
        expect(items.topBar).toContain(key)
      for (const key of expected.slash ?? []) expect(items.slash).toContain(key)
      for (const feature of expected.features ?? [])
        expect(features).toContain(feature)
    }
  })

  it.each(formats)('makes an editor that works without %s', async (format) => {
    const crepe = await createCrepe({ exclude: [format] })
    const { ctx } = crepe.editor
    const expected = cases[format]

    const schema = ctx.get(schemaCtx)
    for (const type of expected.types) {
      expect(schema.nodes[type]).toBeUndefined()
      expect(schema.marks[type]).toBeUndefined()
    }

    const items = itemsOf(crepe)
    for (const key of expected.toolbar ?? [])
      expect(items.toolbar).not.toContain(key)
    for (const key of expected.topBar ?? [])
      expect(items.topBar).not.toContain(key)
    for (const key of expected.slash ?? [])
      expect(items.slash).not.toContain(key)

    const features = useCrepeFeatures(ctx).get()
    for (const feature of expected.features ?? [])
      expect(features).not.toContain(feature)

    // The editor takes an edit, and the document still has all of the
    // text.
    const view = ctx.get(editorViewCtx)
    view.dispatch(view.state.tr.insertText('!', 1))
    const text = view.state.doc.textContent
    for (const letter of 'habcdegklmqrstuwxyz') expect(text).toContain(letter)
    expect(crepe.getMarkdown()).toContain('!')
  })

  it('makes an editor with every format excluded', async () => {
    const crepe = await createCrepe({ exclude: [...formats] })
    const { ctx } = crepe.editor
    const schema = ctx.get(schemaCtx)
    expect(Object.keys(schema.marks)).toEqual([])
    expect(Object.keys(schema.nodes).sort()).toEqual([
      'bullet_list',
      'doc',
      // The frontmatter is not a format of markdown, and stays.
      'frontmatter',
      'list_item',
      'ordered_list',
      'paragraph',
      'text',
    ])

    const items = itemsOf(crepe)
    expect(items.toolbar).toEqual([])
    expect(items.topBar).toEqual(['bullet-list', 'ordered-list', 'task-list'])
    expect(items.slash).toEqual([
      'text',
      'bullet-list',
      'ordered-list',
      'task-list',
      'frontmatter',
    ])
  })

  it('does not show a toolbar that has no item', async () => {
    const crepe = await createCrepe({
      defaultValue: 'some text',
      exclude: [
        'Strong',
        'Emphasis',
        'Strikethrough',
        'InlineCode',
        'Link',
        'Footnote',
      ],
      features: { [CrepeFeature.Latex]: false },
    })
    const view = crepe.editor.ctx.get(editorViewCtx)
    view.focus()
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 5))
    )
    await new Promise((resolve) => setTimeout(resolve, 100))
    const toolbar = view.dom.parentElement?.querySelector('.milkdown-toolbar')
    expect(toolbar?.getAttribute('data-show')).not.toBe('true')
    expect(toolbar?.querySelector('button')).toBeNull()
  })

  it('keeps the markdown of an excluded format as text', async () => {
    const crepe = await createCrepe({
      defaultValue: 'see ![alt](url)\n\n## title\n',
      exclude: ['Image', 'Heading'],
    })
    const { doc } = crepe.editor.ctx.get(editorViewCtx).state
    expect(doc.childCount).toBe(2)
    expect(doc.child(0).textContent).toBe('see ![alt](url)')
    expect(doc.child(1).type.name).toBe('paragraph')
    expect(doc.child(1).textContent).toBe('## title')

    // Also markdown that is set later.
    crepe.setMarkdown('# again\n')
    const after = crepe.editor.ctx.get(editorViewCtx).state.doc
    expect(after.child(0).type.name).toBe('paragraph')
    expect(after.textContent).toBe('# again')
  })

  it('writes the markdown back as it was loaded with preserveSource', async () => {
    const source = '# title\n\ntext\n'
    const crepe = await createCrepe({
      defaultValue: source,
      exclude: ['Heading'],
      preserveSource: true,
    })
    const view = crepe.editor.ctx.get(editorViewCtx)
    expect(view.state.doc.child(0).type.name).toBe('paragraph')
    expect(crepe.getMarkdown()).toBe(source)

    // The block that did not change keeps its text after an edit, and it
    // is read as the same paragraph again.
    view.dispatch(
      view.state.tr.insertText('!', view.state.doc.content.size - 1)
    )
    const written = crepe.getMarkdown()
    expect(written).toBe('# title\n\ntext!\n')
    crepe.setMarkdown(written)
    const { doc } = crepe.editor.ctx.get(editorViewCtx).state
    expect(doc.child(0).type.name).toBe('paragraph')
    expect(doc.child(0).textContent).toBe('# title')
  })

  it('pastes code from VSCode as it is without the code block', async () => {
    const crepe = await createCrepe({
      defaultValue: '',
      exclude: ['CodeBlock'],
    })
    const view = crepe.editor.ctx.get(editorViewCtx)
    const data: Record<string, string> = {
      'text/plain': '# a\n\n  b * c * d',
      'vscode-editor-data': JSON.stringify({ mode: 'typescript' }),
    }
    const event = {
      clipboardData: { getData: (type: string) => data[type] ?? '' },
    } as unknown as ClipboardEvent
    view.someProp('handlePaste', (handle) =>
      handle(view, event, Slice.empty, false)
    )
    // The code is no markdown: it is not a heading, and has no emphasis.
    const { doc } = view.state
    const blocks = Array.from({ length: doc.childCount }, (_, index) =>
      doc.child(index)
    )
    expect(blocks.map((block) => block.type.name)).toEqual([
      'paragraph',
      'paragraph',
      'paragraph',
    ])
    expect(blocks.map((block) => block.textContent)).toEqual([
      '# a',
      '',
      '  b * c * d',
    ])
    expect(
      doc.rangeHasMark(0, doc.content.size, doc.type.schema.marks.emphasis!)
    ).toBe(false)
  })

  it('still reads what the features add to markdown', async () => {
    const crepe = await createCrepe({
      defaultValue: 'a $x$ b\n\n$$\ny\n$$\n\n![alt](url)\n',
      exclude: ['Table'],
    })
    const { doc } = crepe.editor.ctx.get(editorViewCtx).state
    expect(doc.child(0).child(1).type.name).toBe('math_inline')
    expect(doc.child(1).type.name).toBe('code_block')
    expect(doc.child(1).attrs.language).toBe('LaTeX')
    expect(doc.child(2).type.name).toBe('image-block')
    expect(crepe.getMarkdown()).toContain('$$\ny\n$$')
  })

  it('throws on a name that cannot be excluded', () => {
    expect(
      () => new Crepe({ exclude: ['Table', 'Paragraph' as CrepeFormat] })
    ).toThrow('[Crepe]: "Paragraph" cannot be excluded.')
  })

  it('does not add a feature of an excluded format to a builder', async () => {
    const builder = new CrepeBuilder({
      defaultValue: markdown,
      exclude: ['Table', 'Image'],
    })
      .addFeature(table)
      .addFeature(toolbar)
    onTestFinished(async () => {
      await builder.destroy()
    })
    // The editor can be created on its own as well.
    await builder.editor.create()

    const { ctx } = builder.editor
    expect(ctx.get(schemaCtx).nodes.table).toBeUndefined()
    expect(useCrepeFeatures(ctx).get()).toEqual([CrepeFeature.Toolbar])
    expect(ctx.get(editorViewCtx).state.doc.textContent).toContain('| w | x |')
  })
})
