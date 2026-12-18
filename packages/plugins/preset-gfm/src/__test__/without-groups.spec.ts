import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  schemaCtx,
} from '@milkdown/core'
import {
  commonmark,
  remarkUnsupportedPlugin,
} from '@milkdown/preset-commonmark'
import { getMarkdown, withoutGroups } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { getGfmFormat, gfm } from '..'

// Markdown with every node and mark of the two presets.
const markdown = `# h

a **b** *c* \`d\` [e](f) ~~g~~ ![i](j) <b>k</b> l\\
m[^1]

> q

* a

1. b

- [ ] t

---

\`\`\`js
x
\`\`\`

| a | b |
| - | - |
| 1 | 2 |

[^1]: note
`

async function editorWithout(
  group: string,
  fn: (editor: Editor) => void
): Promise<void> {
  const has = (preset: typeof commonmark) =>
    preset.some((plugin) => plugin.meta?.group === group)
  const editor = await Editor.make()
    .config((ctx) => ctx.set(defaultValueCtx, markdown))
    .use(has(commonmark) ? withoutGroups(commonmark, group) : commonmark)
    .use(has(gfm) ? withoutGroups(gfm, group) : gfm)
    .use(remarkUnsupportedPlugin)
    .create()
  try {
    fn(editor)
  } finally {
    await editor.destroy()
  }
}

describe('withoutGroups', () => {
  it('gives every plugin of the presets a group', () => {
    for (const plugin of [...commonmark, ...gfm])
      expect(plugin.meta?.group, plugin.meta?.displayName).toBeTruthy()
  })

  // The groups that the presets say can be left out, with the nodes and
  // marks that they bring.
  it.each([
    ['Heading', ['heading']],
    ['Hardbreak', ['hardbreak']],
    ['Blockquote', ['blockquote']],
    ['CodeBlock', ['code_block']],
    ['Hr', ['hr']],
    ['Image', ['image']],
    ['Html', ['html']],
    ['Emphasis', ['emphasis']],
    ['Strong', ['strong']],
    ['InlineCode', ['inlineCode']],
    ['Link', ['link']],
    ['Strikethrough', ['strike_through']],
    ['Table', ['table', 'table_row', 'table_header', 'table_cell']],
    ['Footnote', ['footnote_definition', 'footnote_reference']],
  ])('makes an editor that works without %s', async (group, names) => {
    await editorWithout(group, (editor) => {
      const schema = editor.ctx.get(schemaCtx)
      for (const name of names) {
        expect(schema.nodes[name]).toBeUndefined()
        expect(schema.marks[name]).toBeUndefined()
      }

      // The plugins that are left take an edit, and the document still
      // has all of the text.
      const view = editor.ctx.get(editorViewCtx)
      view.dispatch(view.state.tr.insertText('!', view.state.doc.content.size))
      const text = view.state.doc.textContent
      for (const letter of 'habcdegklmq1t2') expect(text).toContain(letter)

      const written = editor.action(getMarkdown())
      expect(written).toContain('!')

      // The format of a node or mark that is left out is never active.
      const format = editor.action(getGfmFormat)
      expect(format.block).toBe(group === 'Heading' ? 'paragraph' : 'heading')
      if (group === 'Strong') expect(format.strong).toBe(false)
      if (group === 'Strikethrough') expect(format.strikethrough).toBe(false)
    })
  })

  it('throws on a group that no plugin has', () => {
    expect(() => withoutGroups(commonmark, 'Image', 'image')).toThrow(
      'No plugin has the group "image".'
    )
  })

  it('keeps the plugins of the other groups, in the same order', () => {
    const rest = withoutGroups(commonmark, 'Image', 'Hr')
    expect(rest).toEqual(
      commonmark.filter(
        (plugin) => !['Image', 'Hr'].includes(plugin.meta?.group ?? '')
      )
    )
    expect(rest.length).toBeLessThan(commonmark.length)
  })
})
