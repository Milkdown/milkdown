import type { Editor } from '@milkdown/core'

import { preserveSourceCtx } from '@milkdown/core'
import { describe, expect, it } from 'vitest'

import { markdownOf, viewOf, withEditor } from './test-utils'

const options = {
  config: (ctx: Editor['ctx']) => ctx.set(preserveSourceCtx, true),
}

// Type at the end of the first textblock of a top-level block.
function typeIn(editor: Editor, index: number, text: string) {
  const view = viewOf(editor)
  const { doc } = view.state
  let from = 0
  for (let i = 0; i < index; i++) from += doc.child(i).nodeSize
  let pos = -1
  doc.nodesBetween(from, from + doc.child(index).nodeSize, (node, offset) => {
    if (pos >= 0) return false
    if (node.isTextblock) pos = offset + 1 + node.content.size
    return true
  })
  view.dispatch(view.state.tr.insertText(text, pos))
}

// Each block has something that the serializer rewrites.
const blocks = [
  "import   {a}   from 'b'",
  "<Callout   type='info'\n  count={ 3 }>\n\n- a\n- b\n\n</Callout>",
  'text with <Kbd  k="1">x</Kbd> and { 1+1 }',
  '{\n  props.children\n}',
  'broken <br> here',
  '<Chart></Chart>',
  'last',
]
const source = blocks.join('\n\n')

const edit = (index: number) =>
  withEditor(
    source,
    (editor) => {
      typeIn(editor, index, '!')
      return markdownOf(editor)
    },
    options
  )

describe('mdx with source preservation', () => {
  it('keeps the text of a document that is not edited', async () => {
    const spaced = blocks.join('\n\n\n') + '\n\n'

    expect(await withEditor(spaced, markdownOf, options)).toBe(spaced)
  })

  it('keeps the text of the blocks that are not edited', async () => {
    expect(await edit(6)).toBe(source + '!')
  })

  it('writes only the block that is edited again', async () => {
    // The edit adds a line to what is above the invalid block.
    const edited =
      '<Callout type="info" count={ 3 }>\n  - a!\n  - b\n</Callout>'

    expect(await edit(1)).toBe(
      [blocks[0], edited, ...blocks.slice(2)].join('\n\n')
    )
  })

  it('keeps the text of an invalid block that is edited', async () => {
    expect(await edit(4)).toBe(source.replace('<br> here', '<br> here!'))
  })
})
